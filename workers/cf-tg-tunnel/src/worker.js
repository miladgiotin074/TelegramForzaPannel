import { connect } from "cloudflare:sockets";

/** Keep in sync with packages/shared/src/telegram-dc.ts */
const ALLOWED_DST = new Set([
  "149.154.175.50",
  "149.154.175.53",
  "149.154.167.50",
  "149.154.167.51",
  "149.154.167.41",
  "149.154.175.100",
  "149.154.175.104",
  "149.154.167.91",
  "149.154.167.92",
  "91.108.56.100",
  "91.108.56.109",
  "149.154.171.5",
  "91.105.192.100",
]);

async function toBytes(data) {
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  if (typeof data === "string") return new TextEncoder().encode(data);
  if (data && typeof data.arrayBuffer === "function") {
    return new Uint8Array(await data.arrayBuffer());
  }
  return new Uint8Array();
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      return Response.json({
        ok: true,
        service: "forza-tg-tunnel",
        allowed: ALLOWED_DST.size,
      });
    }

    if (url.pathname !== "/apiws") {
      return new Response("Not found", { status: 404 });
    }

    if ((request.headers.get("Upgrade") || "").toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }

    const token = url.searchParams.get("token") || "";
    if (env.REQUIRE_TOKEN && token !== env.REQUIRE_TOKEN) {
      return new Response("Unauthorized", { status: 401 });
    }

    const dst = url.searchParams.get("dst") || "";
    if (!ALLOWED_DST.has(dst)) {
      return new Response("Forbidden dst", { status: 403 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();

    try {
      const socket = connect({ hostname: dst, port: 443 });
      const reader = socket.readable.getReader();
      const writer = socket.writable.getWriter();

      server.addEventListener("message", async (event) => {
        try {
          await writer.write(await toBytes(event.data));
        } catch {
          try {
            server.close(1011, "tcp write failed");
          } catch {}
        }
      });

      server.addEventListener("close", async () => {
        try {
          await writer.close();
        } catch {}
        try {
          socket.close?.();
        } catch {}
      });

      (async () => {
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value) server.send(value);
          }
        } catch {
        } finally {
          try {
            server.close();
          } catch {}
          try {
            socket.close?.();
          } catch {}
        }
      })();
    } catch {
      try {
        server.close(1011, "tcp connect failed");
      } catch {}
      return new Response("Bad Gateway", { status: 502 });
    }

    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: {
        "Sec-WebSocket-Protocol": "binary",
      },
    });
  },
};