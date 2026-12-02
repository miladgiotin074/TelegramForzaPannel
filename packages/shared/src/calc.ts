import { DEFAULTS } from "./constants.js";

export type ThroughputInput = {
  sessionCount: number;
  dailyCapPerSession: number;
  delayMs: number;
  successRate?: number;
  hoursPerDay?: number;
};

export type ThroughputResult = {
  theoreticalPerDay: number;
  expectedSuccessPerDay: number;
  expectedFailsPerDay: number;
  actionsPerHour: number;
  estimatedHoursToFinish: number | null;
  recommendedSessionsForTarget: (targetCount: number) => number;
  etaIso: (remaining: number) => string | null;
};

export function calculateInviteThroughput(input: ThroughputInput): ThroughputResult {
  const sessions = Math.max(0, input.sessionCount);
  const cap = Math.max(1, input.dailyCapPerSession);
  const delayMs = Math.max(500, input.delayMs);
  const successRate = clamp(input.successRate ?? 0.35, 0.01, 1);
  const hours = clamp(input.hoursPerDay ?? 16, 1, 24);

  const maxByCap = sessions * cap;
  const maxByTime = sessions * Math.floor((hours * 3600 * 1000) / delayMs);
  const theoreticalPerDay = Math.min(maxByCap, maxByTime);
  const expectedSuccessPerDay = Math.floor(theoreticalPerDay * successRate);
  const expectedFailsPerDay = theoreticalPerDay - expectedSuccessPerDay;
  const actionsPerHour = sessions * Math.floor(3600_000 / delayMs);

  function estimatedHoursToFinish(remaining: number): number | null {
    if (actionsPerHour <= 0 || remaining <= 0) return remaining <= 0 ? 0 : null;
    return Number((remaining / actionsPerHour).toFixed(2));
  }

  return {
    theoreticalPerDay,
    expectedSuccessPerDay,
    expectedFailsPerDay,
    actionsPerHour,
    estimatedHoursToFinish: null,
    recommendedSessionsForTarget(targetCount: number) {
      if (targetCount <= 0) return 0;
      const perSession = Math.max(1, Math.floor(cap * successRate));
      return Math.ceil(targetCount / perSession);
    },
    etaIso(remaining: number) {
      const hoursNeeded = estimatedHoursToFinish(remaining);
      if (hoursNeeded == null) return null;
      return new Date(Date.now() + hoursNeeded * 3600_000).toISOString();
    },
  };
}

export function applyJitter(baseMs: number, ratio: number = DEFAULTS.jitterRatio): number {
  const r = clamp(ratio, 0, 0.9);
  const delta = baseMs * r;
  return Math.max(200, Math.round(baseMs - delta + Math.random() * delta * 2));
}

export function progressPercent(done: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(100, Math.round((done / total) * 1000) / 10);
}

export function summarizeJobCounts(counts: Record<string, number>) {
  const success = counts.success ?? 0;
  const failed = (counts.failed ?? 0) + (counts.privacy ?? 0) + (counts.flood ?? 0);
  const skipped = (counts.skipped ?? 0) + (counts.already ?? 0);
  const pending = (counts.pending ?? 0) + (counts.running ?? 0);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const processed = total - pending;
  const successRate = processed > 0 ? success / processed : 0;
  return {
    total,
    processed,
    pending,
    success,
    failed,
    skipped,
    successRate,
    successRatePct: Math.round(successRate * 1000) / 10,
    progressPct: progressPercent(processed, total),
  };
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}