import { DEFAULTS, applyJitter } from "@forza/shared";
import { prisma } from "./prisma.js";

export type SafetyConfig = {
  inviteDelayMs: number;
  scrapeDelayMs: number;
  dailyInviteCap: number;
  hourlyInviteCap: number;
  floodSleepThreshold: number;
  minActionGapMs: number;
  restEveryNInvites: number;
  restMs: number;
  stopOnFloodRatio: number;
  stopOnPrivacyRatio: number;
  safeMode: boolean;
  separateScrapeInviteSessions: boolean;
  floodBufferRatio: number;
  peerFloodCooldownMs: number;
  maxConsecutiveErrors: number;
  errorCooldownMs: number;
  scrapePageSize: number;
  healthMinIntervalMs: number;
  jitterRatio: number;
};

let cached: { at: number; value: SafetyConfig } | null = null;

export async function getSafetyConfig(): Promise<SafetyConfig> {
  if (cached && Date.now() - cached.at < 15_000) return cached.value;

  const row = await prisma.setting.findUnique({ where: { id: "global" } });
  const data = (row?.data || {}) as Record<string, unknown>;

  const value: SafetyConfig = {
    inviteDelayMs: num(data.defaultInviteDelayMs, DEFAULTS.inviteDelayMs),
    scrapeDelayMs: num(data.defaultScrapeDelayMs, DEFAULTS.scrapeDelayMs),
    dailyInviteCap: num(data.defaultDailyInviteCap, DEFAULTS.dailyInviteCap),
    hourlyInviteCap: num(data.defaultHourlyInviteCap, DEFAULTS.hourlyInviteCap),
    floodSleepThreshold: num(data.floodSleepThreshold, DEFAULTS.floodSleepThreshold),
    minActionGapMs: num(data.minActionGapMs, DEFAULTS.minActionGapMs),
    restEveryNInvites: num(data.restEveryNInvites, DEFAULTS.restEveryNInvites),
    restMs: num(data.restMs, DEFAULTS.restMs),
    stopOnFloodRatio: num(data.stopOnFloodRatio, DEFAULTS.stopOnFloodRatio),
    stopOnPrivacyRatio: num(data.stopOnPrivacyRatio, DEFAULTS.stopOnPrivacyRatio),
    safeMode: bool(data.safeMode, true),
    separateScrapeInviteSessions: bool(data.separateScrapeInviteSessions, true),
    floodBufferRatio: DEFAULTS.floodBufferRatio,
    peerFloodCooldownMs: DEFAULTS.peerFloodCooldownMs,
    maxConsecutiveErrors: DEFAULTS.maxConsecutiveErrors,
    errorCooldownMs: DEFAULTS.errorCooldownMs,
    scrapePageSize: DEFAULTS.scrapePageSize,
    healthMinIntervalMs: DEFAULTS.healthMinIntervalMs,
    jitterRatio: DEFAULTS.jitterRatio,
  };

  // Hard floor in safe mode — never go too aggressive
  if (value.safeMode) {
    value.inviteDelayMs = Math.max(value.inviteDelayMs, 15_000);
    value.scrapeDelayMs = Math.max(value.scrapeDelayMs, 2_500);
    value.dailyInviteCap = Math.min(value.dailyInviteCap, 30);
    value.hourlyInviteCap = Math.min(value.hourlyInviteCap, 8);
    value.minActionGapMs = Math.max(value.minActionGapMs, 12_000);
  }

  cached = { at: Date.now(), value };
  return value;
}

export function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export function safeDelay(baseMs: number, jitterRatio: number = DEFAULTS.jitterRatio) {
  return applyJitter(baseMs, jitterRatio);
}

/** Adaptive slowdown when privacy/errors climb. */
export function adaptiveInviteDelay(
  baseMs: number,
  stats: { processed: number; privacy: number; failed: number; floodHits: number },
  cfg: SafetyConfig,
) {
  let ms = baseMs;
  if (stats.processed >= 8) {
    const privacyRatio = stats.privacy / Math.max(1, stats.processed);
    const failRatio = (stats.failed + stats.floodHits) / Math.max(1, stats.processed);
    if (privacyRatio > 0.45) ms = Math.round(ms * 1.35);
    if (failRatio > 0.2) ms = Math.round(ms * 1.5);
    if (failRatio > 0.35) ms = Math.round(ms * 1.8);
  }
  if (cfg.safeMode) ms = Math.max(ms, cfg.minActionGapMs);
  return safeDelay(ms, cfg.jitterRatio);
}

export function hourKey(d = new Date()) {
  return d.toISOString().slice(0, 13); // YYYY-MM-DDTHH
}

export function dayKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

function num(v: unknown, fallback: number) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function bool(v: unknown, fallback: boolean) {
  return typeof v === "boolean" ? v : fallback;
}