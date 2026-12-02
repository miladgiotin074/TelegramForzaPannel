import { TelegramClient, Api } from "teleproto";
import { StringSession } from "teleproto/sessions";
import { FloodWaitError } from "teleproto/errors";
import { prisma } from "./prisma.js";
import { decryptSecret } from "./crypto.js";
import { dayKey, getSafetyConfig, hourKey, sleep } from "./safety.js";

const clients = new Map<string, TelegramClient>();
const sessionLocks = new Map<string, Promise<void>>();
const lastActionAt = new Map<string, number>();

function socksProxy() {
  const ip = process.env.SOCKS_HOST || "127.0.0.1";
  const port = Number(process.env.SOCKS_PORT || 1080);
  return {
    ip,
    port,
    socksType: 5 as const,
    timeout: 25,
  };
}

/** Serialize all Telegram actions for a single session. */
export async function withSessionLock<T>(sessionId: string, fn: () => Promise<T>): Promise<T> {
  const prev = sessionLocks.get(sessionId) || Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  sessionLocks.set(
    sessionId,
    prev.then(() => gate).catch(() => gate),
  );
  await prev.catch(() => {});
  try {
    return await fn();
  } finally {
    release();
  }
}

export async function getClient(sessionId: string): Promise<TelegramClient> {
  const existing = clients.get(sessionId);
  if (existing?.connected) return existing;

  const row = await prisma.session.findUniqueOrThrow({ where: { id: sessionId } });
  await maybeClearExpiredGuards(row);

  if (row.floodUntil && row.floodUntil > new Date()) {
    throw new Error(`session flooded until ${row.floodUntil.toISOString()}`);
  }
  if (row.cooldownUntil && row.cooldownUntil > new Date()) {
    throw new Error(`session cooldown until ${row.cooldownUntil.toISOString()}`);
  }

  const cfg = await getSafetyConfig();
  const sessionString = decryptSecret(row.sessionEnc);
  const apiId = Number(process.env.TG_API_ID);
  const apiHash = process.env.TG_API_HASH || "";
  if (!apiId || !apiHash) throw new Error("TG_API_ID / TG_API_HASH missing");

  const client = new TelegramClient(new StringSession(sessionString), apiId, apiHash, {
    connectionRetries: 3,
    autoReconnect: true,
    // Keep low: long waits are handled by parking the session, not blocking the worker.
    floodSleepThreshold: Math.min(cfg.floodSleepThreshold, 25),
    proxy: socksProxy(),
  });

  await client.connect();
  if (!(await client.isUserAuthorized())) {
    await prisma.session.update({
      where: { id: sessionId },
      data: { status: "dead", lastError: "not authorized" },
    });
    throw new Error("session not authorized");
  }

  clients.set(sessionId, client);
  return client;
}

export async function releaseClient(sessionId: string) {
  const client = clients.get(sessionId);
  if (!client) return;
  try {
    await client.disconnect();
  } catch {}
  clients.delete(sessionId);
}

async function maybeClearExpiredGuards(row: {
  id: string;
  status: string;
  floodUntil: Date | null;
  cooldownUntil: Date | null;
}) {
  const now = new Date();
  const clearFlood = Boolean(row.floodUntil && row.floodUntil <= now);
  const clearCooldown = Boolean(row.cooldownUntil && row.cooldownUntil <= now);
  if (!clearFlood && !clearCooldown) return;

  const hard = ["limited", "frozen", "dead"].includes(row.status);
  await prisma.session.update({
    where: { id: row.id },
    data: {
      status: hard ? row.status : row.status === "flood" || row.status === "cooldown" ? "active" : row.status,
      floodUntil: clearFlood ? null : undefined,
      cooldownUntil: clearCooldown ? null : undefined,
      ...(clearFlood || clearCooldown ? { lastError: null } : {}),
    },
  });
}

export async function healthCheck(sessionId: string) {
  const row = await prisma.session.findUniqueOrThrow({ where: { id: sessionId } });
  const cfg = await getSafetyConfig();

  // Never poke a flooded/cooling-down session.
  if (row.floodUntil && row.floodUntil > new Date()) {
    return { ok: false, error: "skipped: flood active" };
  }
  if (row.cooldownUntil && row.cooldownUntil > new Date()) {
    return { ok: false, error: "skipped: cooldown active" };
  }
  if (["dead", "frozen", "limited"].includes(row.status)) {
    return { ok: false, error: `skipped: ${row.status}` };
  }
  if (
    row.lastHealthAt &&
    Date.now() - row.lastHealthAt.getTime() < cfg.healthMinIntervalMs
  ) {
    return { ok: true, skipped: true };
  }

  try {
    const client = await getClient(sessionId);
    const me = await client.getMe();
    await prisma.session.update({
      where: { id: sessionId },
      data: {
        status: "active",
        lastHealthAt: new Date(),
        lastError: null,
        username: "username" in me ? me.username || null : null,
        tgUserId: String(me.id),
        phone: "phone" in me ? me.phone || null : null,
      },
    });
    return { ok: true, me };
  } catch (err) {
    const message = err instanceof Error ? err.message : "health failed";
    if (message.includes("skipped:")) return { ok: false, error: message };
    await prisma.session.update({
      where: { id: sessionId },
      data: {
        status: message.toLowerCase().includes("flood") ? "flood" : "offline",
        lastError: message,
        lastHealthAt: new Date(),
      },
    });
    return { ok: false, error: message };
  }
}

export async function markFlood(sessionId: string, seconds: number) {
  const cfg = await getSafetyConfig();
  const buffered = Math.ceil(seconds * (1 + cfg.floodBufferRatio)) + 15;
  const until = new Date(Date.now() + buffered * 1000);
  await prisma.session.update({
    where: { id: sessionId },
    data: {
      status: "flood",
      floodUntil: until,
      lastError: `FLOOD_WAIT_${seconds} (+buffer => ${buffered}s)`,
      consecutiveErrors: { increment: 1 },
    },
  });
  // Drop live socket so we don't keep hammering while limited.
  await releaseClient(sessionId);
}

export async function markPeerFlood(sessionId: string) {
  const cfg = await getSafetyConfig();
  const until = new Date(Date.now() + cfg.peerFloodCooldownMs);
  const row = await prisma.session.findUniqueOrThrow({ where: { id: sessionId } });
  // First PEER_FLOOD => long cooldown (recoverable). Repeated => limited.
  const harden = row.consecutiveErrors >= cfg.maxConsecutiveErrors;
  await prisma.session.update({
    where: { id: sessionId },
    data: {
      status: harden ? "limited" : "cooldown",
      cooldownUntil: until,
      lastError: harden
        ? "PEER_FLOOD repeated — marked limited"
        : "PEER_FLOOD — long cooldown to protect account",
      consecutiveErrors: { increment: 1 },
    },
  });
  await releaseClient(sessionId);
}

export async function markCooldown(sessionId: string, ms: number, reason: string) {
  const until = new Date(Date.now() + ms);
  await prisma.session.update({
    where: { id: sessionId },
    data: {
      status: "cooldown",
      cooldownUntil: until,
      lastError: reason,
    },
  });
}

export async function noteActionSuccess(sessionId: string) {
  lastActionAt.set(sessionId, Date.now());
  await prisma.session.update({
    where: { id: sessionId },
    data: {
      lastActionAt: new Date(),
      consecutiveErrors: 0,
      status: "active",
    },
  });
}

export async function noteActionError(sessionId: string, message: string) {
  const cfg = await getSafetyConfig();
  const updated = await prisma.session.update({
    where: { id: sessionId },
    data: {
      consecutiveErrors: { increment: 1 },
      lastError: message,
      lastActionAt: new Date(),
    },
  });
  if (updated.consecutiveErrors >= cfg.maxConsecutiveErrors) {
    await markCooldown(
      sessionId,
      cfg.errorCooldownMs,
      `auto-cooldown after ${updated.consecutiveErrors} consecutive errors`,
    );
  }
}

export async function bumpInviteCounter(sessionId: string) {
  const session = await prisma.session.findUniqueOrThrow({ where: { id: sessionId } });
  const today = dayKey();
  const hour = hourKey();

  const dayReset = session.invitesDayKey !== today;
  const hourReset = session.invitesHourKey !== hour;

  const updated = await prisma.session.update({
    where: { id: sessionId },
    data: {
      invitesDayKey: today,
      invitesToday: dayReset ? 1 : { increment: 1 },
      invitesHourKey: hour,
      invitesThisHour: hourReset ? 1 : { increment: 1 },
      lastActionAt: new Date(),
      consecutiveErrors: 0,
    },
  });

  lastActionAt.set(sessionId, Date.now());

  const cfg = await getSafetyConfig();
  // Periodic rest after N successful invites
  if (updated.invitesToday > 0 && updated.invitesToday % cfg.restEveryNInvites === 0) {
    await markCooldown(
      sessionId,
      cfg.restMs,
      `rest after ${cfg.restEveryNInvites} invites (today=${updated.invitesToday})`,
    );
  }

  return updated.invitesToday;
}

export async function ensureActionGap(sessionId: string) {
  const cfg = await getSafetyConfig();
  const row = await prisma.session.findUnique({ where: { id: sessionId } });
  const mem = lastActionAt.get(sessionId) || 0;
  const db = row?.lastActionAt?.getTime() || 0;
  const last = Math.max(mem, db);
  if (!last) return;
  const wait = cfg.minActionGapMs - (Date.now() - last);
  if (wait > 0) await sleep(wait);
}

export async function canInvite(sessionId: string, opts?: { requireRole?: boolean }) {
  const session = await prisma.session.findUniqueOrThrow({ where: { id: sessionId } });
  await maybeClearExpiredGuards(session);
  const fresh = await prisma.session.findUniqueOrThrow({ where: { id: sessionId } });
  const cfg = await getSafetyConfig();

  if (["dead", "frozen", "limited"].includes(fresh.status)) {
    return { ok: false as const, reason: fresh.status };
  }
  if (fresh.floodUntil && fresh.floodUntil > new Date()) {
    return { ok: false as const, reason: "flood" };
  }
  if (fresh.cooldownUntil && fresh.cooldownUntil > new Date()) {
    return { ok: false as const, reason: "cooldown" };
  }
  if (opts?.requireRole !== false && fresh.role === "scrape") {
    return { ok: false as const, reason: "role_scrape_only" };
  }

  const today = dayKey();
  const hour = hourKey();
  const usedDay = fresh.invitesDayKey === today ? fresh.invitesToday : 0;
  const usedHour = fresh.invitesHourKey === hour ? fresh.invitesThisHour : 0;
  const dailyCap = Math.min(fresh.dailyInviteCap, cfg.dailyInviteCap);
  const hourlyCap = Math.min(fresh.hourlyInviteCap || cfg.hourlyInviteCap, cfg.hourlyInviteCap);

  if (usedDay >= dailyCap) return { ok: false as const, reason: "daily_cap" };
  if (usedHour >= hourlyCap) return { ok: false as const, reason: "hourly_cap" };

  return {
    ok: true as const,
    remainingDay: dailyCap - usedDay,
    remainingHour: hourlyCap - usedHour,
    usedDay,
    usedHour,
  };
}

export async function canScrape(sessionId: string) {
  const session = await prisma.session.findUniqueOrThrow({ where: { id: sessionId } });
  await maybeClearExpiredGuards(session);
  const fresh = await prisma.session.findUniqueOrThrow({ where: { id: sessionId } });
  if (["dead", "frozen", "limited"].includes(fresh.status)) {
    return { ok: false as const, reason: fresh.status };
  }
  if (fresh.floodUntil && fresh.floodUntil > new Date()) {
    return { ok: false as const, reason: "flood" };
  }
  if (fresh.cooldownUntil && fresh.cooldownUntil > new Date()) {
    return { ok: false as const, reason: "cooldown" };
  }
  if (fresh.role === "invite") {
    return { ok: false as const, reason: "role_invite_only" };
  }
  return { ok: true as const };
}

/** Prefer least-used healthy session for invites. */
export async function pickBestInviteSession(sessionIds: string[]) {
  const scored: Array<{ id: string; score: number }> = [];
  for (const id of sessionIds) {
    const gate = await canInvite(id);
    if (!gate.ok) continue;
    const score = (gate.remainingHour || 0) * 10 + (gate.remainingDay || 0);
    scored.push({ id, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.id || null;
}

export function isFlood(err: unknown): err is FloodWaitError {
  return err instanceof FloodWaitError;
}

export { Api };