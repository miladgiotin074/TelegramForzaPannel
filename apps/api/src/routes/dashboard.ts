import type { FastifyInstance } from "fastify";
import type { Prisma } from "@prisma/client";
import { calculateInviteThroughput, summarizeJobCounts } from "@forza/shared";
import { prisma } from "../lib/prisma.js";

export async function dashboardRoutes(app: FastifyInstance) {
  app.addHook("preHandler", app.authenticate);

  app.get("/api/dashboard", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const [
      sessionGroups,
      targetCount,
      withUsername,
      readyTargets,
      workers,
      recentJobs,
      recentLogs,
      settings,
      runningJobs,
      invitesTodayAgg,
      floodSessions,
    ] = await Promise.all([
      prisma.session.groupBy({ by: ["status"], _count: true }),
      prisma.targetUser.count(),
      prisma.targetUser.count({ where: { username: { not: null } } }),
      prisma.targetUser.count({ where: { status: { in: ["new", "ready"] }, isBot: false } }),
      prisma.cfWorker.findMany({ where: { enabled: true } }),
      prisma.job.findMany({ orderBy: { createdAt: "desc" }, take: 8 }),
      prisma.activityLog.findMany({ orderBy: { createdAt: "desc" }, take: 20 }),
      prisma.setting.findUnique({ where: { id: "global" } }),
      prisma.job.count({ where: { status: { in: ["running", "queued"] } } }),
      prisma.session.aggregate({
        _sum: { invitesToday: true },
        where: { invitesDayKey: today },
      }),
      prisma.session.count({
        where: {
          OR: [
            { status: "flood" },
            { floodUntil: { gt: new Date() } },
          ],
        },
      }),
    ]);

    const byStatus = Object.fromEntries(sessionGroups.map((g) => [g.status, g._count]));
    const activeSessions = byStatus.active ?? 0;
    const data = (settings?.data || {}) as Record<string, number>;
    const delayMs = data.defaultInviteDelayMs || 8000;
    const dailyCap = data.defaultDailyInviteCap || 40;

    const plan = calculateInviteThroughput({
      sessionCount: activeSessions,
      dailyCapPerSession: dailyCap,
      delayMs,
      successRate: 0.35,
    });

    const jobSummaries = await Promise.all(
      recentJobs.map(async (job) => {
        const grouped = await prisma.jobItem.groupBy({
          by: ["status"],
          where: { jobId: job.id },
          _count: true,
        });
        const counts = Object.fromEntries(grouped.map((g) => [g.status, g._count]));
        return { job, summary: summarizeJobCounts(counts) };
      }),
    );

    const invitesToday = invitesTodayAgg._sum.invitesToday || 0;
    const dailyBudget = activeSessions * dailyCap;
    const budgetUsedPct = dailyBudget > 0 ? Math.round((invitesToday / dailyBudget) * 1000) / 10 : 0;

    return {
      sessions: {
        total: sessionGroups.reduce((a, g) => a + g._count, 0),
        active: activeSessions,
        flood: floodSessions,
        byStatus,
      },
      targets: {
        total: targetCount,
        withUsername,
        withoutUsername: targetCount - withUsername,
        ready: readyTargets,
      },
      workers: {
        enabled: workers.length,
        hosts: workers.map((w) => w.host),
      },
      capacity: {
        theoreticalPerDay: plan.theoreticalPerDay,
        expectedSuccessPerDay: plan.expectedSuccessPerDay,
        actionsPerHour: plan.actionsPerHour,
        delayMs,
        dailyCap,
        invitesToday,
        dailyBudget,
        budgetUsedPct,
        etaReadyTargets: plan.etaIso(readyTargets),
      },
      runningJobs,
      recentJobs: jobSummaries,
      recentLogs,
    };
  });

  app.get("/api/settings", async () => {
    const settings = await prisma.setting.findUnique({ where: { id: "global" } });
    return { settings: settings?.data || {} };
  });

  app.put("/api/settings", async (req) => {
    const body = req.body as Record<string, unknown>;
    const current = await prisma.setting.findUnique({ where: { id: "global" } });
    const merged = {
      ...((current?.data as Record<string, unknown>) || {}),
      ...body,
    };
    const data = merged as Prisma.InputJsonValue;
    const settings = await prisma.setting.upsert({
      where: { id: "global" },
      update: { data },
      create: { id: "global", data },
    });
    return { settings: settings.data };
  });

  app.get("/api/logs", async (req) => {
    const q = req.query as { scope?: string; limit?: string };
    const logs = await prisma.activityLog.findMany({
      where: q.scope ? { scope: q.scope } : undefined,
      orderBy: { createdAt: "desc" },
      take: Math.min(200, Number(q.limit || 50)),
    });
    return { logs };
  });
}