export function calculateInviteThroughput(input: {
  sessionCount: number;
  dailyCapPerSession: number;
  delayMs: number;
  successRate?: number;
  hoursPerDay?: number;
}) {
  const sessions = Math.max(0, input.sessionCount);
  const cap = Math.max(1, input.dailyCapPerSession);
  const delayMs = Math.max(500, input.delayMs);
  const successRate = Math.min(1, Math.max(0.01, input.successRate ?? 0.35));
  const hours = Math.min(24, Math.max(1, input.hoursPerDay ?? 16));
  // hours used below in maxByTime

  const maxByCap = sessions * cap;
  const maxByTime = sessions * Math.floor((hours * 3600 * 1000) / delayMs);
  const theoreticalPerDay = Math.min(maxByCap, maxByTime);
  const expectedSuccessPerDay = Math.floor(theoreticalPerDay * successRate);
  const expectedFailsPerDay = theoreticalPerDay - expectedSuccessPerDay;
  const actionsPerHour = sessions * Math.floor(3600_000 / delayMs);

  function estimatedHoursToFinish(remaining: number) {
    if (actionsPerHour <= 0 || remaining <= 0) return remaining <= 0 ? 0 : null;
    return Number((remaining / actionsPerHour).toFixed(2));
  }

  return {
    theoreticalPerDay,
    expectedSuccessPerDay,
    expectedFailsPerDay,
    actionsPerHour,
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