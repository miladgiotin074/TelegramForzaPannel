import net from "node:net";
import { Redis } from "ioredis";
import { WebSocket } from "ws";
import {
  ALL_TELEGRAM_DC_IPS,
  guessDcId,
  isTelegramDcIp,
  loadRootEnv,
} from "@forza/shared";

loadRootEnv();

const HOST = process.env.SOCKS_HOST || "0.0.0.0";
const PORT = Number(process.env.SOCKS_PORT || 1080);
const REQUIRE_CF = (process.env.BRIDGE_REQUIRE_CF || "true") === "true";
const CF_TOKEN = process.env.CF_WORKER_TOKEN || "";

let dynamicHosts: string[] = [];
let dynamicTokens: Record<string, string> = {};

function envHosts(): string[] {
  return (process.env.CF_WORKER_HOSTS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((h) => h.replace(/^https?:\/\//, "").replace(/\/$/, ""));
}

function workerHosts(): string[] {
  return dynamicHosts.length ? dynamicHosts : envHosts();
}

async function refreshWorkersFromRedis() {
  try {
    const redis = new Redis(process.env.REDIS_URL || "redis://localhost:6379", {
      maxRetriesPerRequest: 1,
      lazyConnect: true,
    });
    await redis.connect();
    const raw = await redis.get("forza:cf-workers");
    await redis.quit();
    if (!raw) return;
    const parsed = JSON.parse(raw) as {
      hosts?: string[];
      tokens?: Record<string, string>;
    };
    dynamicHosts = (parsed.hosts || []).map((h) =>
      h.replace(/^https?:\/\//, "").replace(/\/$/, ""),
    );
    dynamicTokens = parsed.tokens || {};
  } catch {
    // keep env fallback
  }
}

let rr = 0;
function pickWorkerHost(): string | null {
  const hosts = workerHosts();
  if (!hosts.length) return null;
  const host = hosts[rr % hosts.length]!;
  rr += 1;
  return host;
}

function tokenFor(host: string) {
  return dynamicTokens[host] || CF_TOKEN || "";
}

function log(...args: unknown[]) {
  console.log(new Date().toISOString(), "[socks-bridge]", ...args);
}

function readExact(socket: net.Socket, len: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const tryRead = () => {
      const buf = socket.read(len);
      if (buf) {
        cleanup();
        if (buf.length < len) reject(new Error("short read"));
        else resolve(buf);
        return;
      }
    };
    const onReadable = () => tryRead();
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    const onClose = () => {
      cleanup();
      reject(new Error("socket closed"));
    };
    const cleanup = () => {
      socket.off("readable", onReadable);
      socket.off("error", onError);
      socket.off("close", onClose);
    };
    socket.on("readable", onReadable);
    socket.on("error", onError);
    socket.on("close", onClose);
    tryRead();
  });
}

async function handleSocks5(socket: net.Socket) {
  // greeting
  const head = await readExact(socket, 2);
  const nMethods = head[1]!;
  await readExact(socket, nMethods);
  socket.write(Buffer.from([0x05, 0x00])); // no auth

  const req = await readExact(socket, 4);
  const cmd = req[1]!;
  const atyp = req[3]!;
  if (cmd !== 0x01) {
    socket.write(Buffer.from([0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
    socket.end();
    return;
  }

  let destHost = "";
  if (atyp === 0x01) {
    const addr = await readExact(socket, 4);
    destHost = Array.from(addr).join(".");
  } else if (atyp === 0x03) {
    const lenBuf = await readExact(socket, 1);
    const hostBuf = await readExact(socket, lenBuf[0]!);
    destHost = hostBuf.toString("utf8");
  } else if (atyp === 0x04) {
    await readExact(socket, 16);
    socket.write(Buffer.from([0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
    socket.end();
    return;
  } else {
    socket.end();
    return;
  }

  const portBuf = await readExact(socket, 2);
  const destPort = portBuf.readUInt16BE(0);

  const allowed =
    isTelegramDcIp(destHost) ||
    ALL_TELEGRAM_DC_IPS.includes(destHost) ||
    destHost.endsWith(".telegram.org") ||
    destHost.includes("telegram");

  if (!allowed) {
    log("reject non-telegram destination", destHost, destPort);
    socket.write(Buffer.from([0x05, 0x02, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
    socket.end();
    return;
  }

  // Resolve hostname-like to known DC IP when needed
  let dstIp = destHost;
  if (!isTelegramDcIp(destHost)) {
    // Prefer DC2 as default Telegram entry when hostname given
    dstIp = "149.154.167.51";
  }

  const workerHost = pickWorkerHost();
  if (!workerHost) {
    if (REQUIRE_CF) {
      log("no CF_WORKER_HOSTS configured");
      socket.write(Buffer.from([0x05, 0x01, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
      socket.end();
      return;
    }
    // Direct fallback (dev only)
    const upstream = net.connect({ host: destHost, port: destPort }, () => {
      socket.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
      socket.pipe(upstream);
      upstream.pipe(socket);
    });
    upstream.on("error", () => socket.end());
    return;
  }

  const dc = guessDcId(dstIp) ?? 2;
  const qs = new URLSearchParams({
    dst: dstIp,
    dc: String(dc),
    media: destPort === 443 ? "0" : "0",
  });
  const token = tokenFor(workerHost);
  if (token) qs.set("token", token);

  const wsUrl = `wss://${workerHost}/apiws?${qs.toString()}`;
  log("tunnel", { destHost, destPort, dstIp, workerHost, dc });

  const ws = new WebSocket(wsUrl, "binary", {
    handshakeTimeout: 15000,
  });

  const pending: Buffer[] = [];
  let open = false;

  ws.on("open", () => {
    open = true;
    socket.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
    for (const chunk of pending) ws.send(chunk);
    pending.length = 0;
  });

  ws.on("message", (data) => {
    if (socket.destroyed) return;
    const buf = Buffer.isBuffer(data)
      ? data
      : Buffer.from(data as ArrayBuffer);
    socket.write(buf);
  });

  ws.on("error", (err) => {
    log("ws error", err.message);
    if (!open) {
      socket.write(Buffer.from([0x05, 0x05, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
    }
    socket.end();
  });

  ws.on("close", () => socket.end());

  socket.on("data", (chunk) => {
    if (!open) {
      pending.push(chunk);
      return;
    }
    if (ws.readyState === WebSocket.OPEN) ws.send(chunk);
  });

  socket.on("close", () => {
    try {
      ws.close();
    } catch {}
  });
  socket.on("error", () => {
    try {
      ws.close();
    } catch {}
  });
}

const server = net.createServer((socket) => {
  handleSocks5(socket).catch((err) => {
    log("handler error", err instanceof Error ? err.message : err);
    socket.destroy();
  });
});

server.listen(PORT, HOST, async () => {
  await refreshWorkersFromRedis();
  setInterval(() => {
    refreshWorkersFromRedis().catch(() => {});
  }, 10_000);
  log(`listening on ${HOST}:${PORT}`);
  log(`CF workers: ${workerHosts().join(", ") || "(none)"}`);
  log(`require CF: ${REQUIRE_CF}`);
});