export const QUEUE_NAMES = {
  scrape: "forza-scrape",
  invite: "forza-invite",
  sessionHealth: "forza-session-health",
  login: "forza-login",
} as const;

export const SESSION_STATUSES = [
  "pending",
  "active",
  "flood",
  "limited",
  "frozen",
  "dead",
  "offline",
  "cooldown",
] as const;

export type SessionStatus = (typeof SESSION_STATUSES)[number];

export const JOB_STATUSES = [
  "queued",
  "running",
  "paused",
  "completed",
  "failed",
  "cancelled",
] as const;

export type JobStatus = (typeof JOB_STATUSES)[number];

export const JOB_ITEM_STATUSES = [
  "pending",
  "running",
  "success",
  "skipped",
  "failed",
  "flood",
  "privacy",
  "already",
] as const;

export type JobItemStatus = (typeof JOB_ITEM_STATUSES)[number];

/** Conservative defaults to reduce Telegram account restrictions. */
export const DEFAULTS = {
  inviteDelayMs: 25_000,
  scrapeDelayMs: 4_000,
  dailyInviteCap: 20,
  hourlyInviteCap: 5,
  floodSleepThreshold: 25,
  maxConcurrentSessions: 10,
  jitterRatio: 0.55,
  minActionGapMs: 20_000,
  restEveryNInvites: 4,
  restMs: 180_000,
  floodBufferRatio: 0.25,
  peerFloodCooldownMs: 6 * 60 * 60_000,
  maxConsecutiveErrors: 3,
  errorCooldownMs: 45 * 60_000,
  stopOnFloodRatio: 0.12,
  stopOnPrivacyRatio: 0.7,
  scrapePageSize: 100,
  healthMinIntervalMs: 10 * 60_000,
} as const;