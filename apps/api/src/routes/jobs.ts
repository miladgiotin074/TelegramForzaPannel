import type { FastifyInstance } from "fastify";
import {
  calculateInviteThroughput,
  createInviteCampaignSchema,
  createScrapeJobSchema,
  summarizeJobCounts,
} from "@forza/shared";
import { prisma } from "../lib/prisma.js";
import { enqueueInvite, enqueueScrape } from "../lib/queue.js";
import { activity } from "../lib/log.js";

async function countsForJob(jobId: string) {
  const grouped = await prisma.jobItem.groupBy({
    by: ["status"],
    where: { jobId },
    _count: true,
  });
  const counts = Object.fromEntries(grouped.map((g) => [g.status, g._count]));
  return { counts, summary: summarizeJobCounts(counts) };
}

export async function jobRoutes(app: FastifyInstance) {
  app.addHook("preHandler", app.authenticate);

  app.get("/api/jobs", async (req) => {
    const q = req.query as { type?: string; status?: string; limit?: string };
    const jobs = await prisma.job.findMany({
      where: {
        type: q.type || undefined,
        status: q.status || undefined,
      },
      orderBy: { createdAt: "desc" },
      take: Math.min(100, Number(q.limit || 40)),
      include: { campaign: true },
    });
    const withCounts = await Promise.all(
      jobs.map(async (job) => {
        const { summary, counts } = await countsForJob(job.id);
        return { ...job, summary, counts };
      }),
    );
    return { jobs: withCounts };
  });

  app.get("/api/jobs/:id", async (req) => {
    const { id } = req.params as { id: string };
    const q = req.query as { itemStatus?: string; page?: string; pageSize?: string };
    const page = Math.max(1, Number(q.page || 1));
    const pageSize = Math.min(200, Math.max(1, Number(q.pageSize || 50)));

    const job = await prisma.job.findUniqueOrThrow({
      where: { id },
      include: { campaign: true },
    });

    const itemWhere = {
      jobId: id,
      ...(q.itemStatus ? { status: q.itemStatus } : {}),
    };

    const [itemsTotal, items, { summary, counts }] = await Promise.all([
      prisma.jobItem.count({ where: itemWhere }),
      prisma.jobItem.findMany({
        where: itemWhere,
        orderBy: { updatedAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          targetUser: true,
          session: { select: { id: true, label: true, phone: true, status: true } },
        },
      }),
      countsForJob(id),
    ]);

    const payload = job.payload as { delayMs?: number; sessionIds?: string[] };
    const remaining = summary.pending;
    const sessions = payload.sessionIds?.length || 1;
    const delayMs = payload.delayMs || 8000;
    const actionsPerHour = sessions * Math.floor(3600_000 / delayMs);
    const etaHours = actionsPerHour > 0 ? Number((remaining / actionsPerHour).toFixed(2)) : null;

    return {
      job,
      summary,
      counts,
      items,
      itemsTotal,
      page,
      pageSize,
      eta: {
        remaining,
        actionsPerHour,
        etaHours,
        etaAt: etaHours != null ? new Date(Date.now() + etaHours * 3600_000).toISOString() : null,
      },
    };
  });

  app.get("/api/jobs/:id/export", async (req, reply) => {
    const { id } = req.params as { id: string };
    const items = await prisma.jobItem.findMany({
      where: { jobId: id },
      orderBy: { createdAt: "asc" },
      include: {
        targetUser: true,
        session: { select: { label: true, phone: true } },
      },
    });

    const lines = [
      "status,tgUserId,username,session,error,attempts,updatedAt",
      ...items.map((i) =>
        [
          i.status,
          i.targetUser?.tgUserId || "",
          i.targetUser?.username || "",
          i.session?.label || i.session?.phone || "",
          JSON.stringify(i.error || ""),
          i.attempts,
          i.updatedAt.toISOString(),
        ].join(","),
      ),
    ];

    reply.header("Content-Type", "text/csv; charset=utf-8");
    reply.header("Content-Disposition", `attachment; filename="job-${id}.csv"`);
    return lines.join("\n");
  });

  app.post("/api/jobs/scrape", async (req, reply) => {
    const body = createScrapeJobSchema.parse(req.body);
    const job = await prisma.job.create({
      data: {
        type: "scrape",
        status: "queued",
        payload: body,
        progress: { collected: 0 },
      },
    });
    await enqueueScrape(job.id);
    await activity("jobs", `Scrape job ${job.id} queued`, body);
    return reply.code(201).send({ job });
  });

  app.post("/api/campaigns/invite", async (req, reply) => {
    const body = createInviteCampaignSchema.parse(req.body);

    const where: Record<string, unknown> = { isBot: false };
    if (body.targetFilter.tag) where.tag = body.targetFilter.tag;
    if (body.targetFilter.sourceGroupId) where.sourceGroupId = body.targetFilter.sourceGroupId;
    if (body.targetFilter.onlyWithUsername) where.username = { not: null };
    if (body.targetFilter.statuses?.length) where.status = { in: body.targetFilter.statuses };
    else where.status = { in: ["new", "ready"] };

    const targets = await prisma.targetUser.findMany({
      where,
      take: body.targetFilter.limit || 50_000,
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });

    if (!targets.length) {
      return reply.code(400).send({ error: "هیچ تارگت سازگاری پیدا نشد" });
    }

    // Clamp aggressive campaigns server-side before queueing
    const safeDelay = Math.max(body.delayMs, 15_000);
    const safeDaily = Math.min(body.dailyCapPerSession, 30);
    const safeHourly = Math.min(body.hourlyCapPerSession || 5, 10);
    const safePayload = {
      ...body,
      delayMs: safeDelay,
      dailyCapPerSession: safeDaily,
      hourlyCapPerSession: safeHourly,
      safeMode: body.safeMode !== false,
      onlyWithUsernameForced: body.targetFilter.onlyWithUsername !== false,
    };

    const campaign = await prisma.campaign.create({
      data: {
        name: body.name,
        destination: body.destination,
        settings: safePayload,
        status: "running",
        sessionIds: body.sessionIds,
      },
    });

    const job = await prisma.job.create({
      data: {
        type: "invite",
        status: "queued",
        campaignId: campaign.id,
        payload: safePayload,
        progress: { total: targets.length },
      },
    });

    const items = targets.map((t, idx) => ({
      jobId: job.id,
      targetUserId: t.id,
      sessionId: body.sessionIds[idx % body.sessionIds.length],
      status: "pending",
    }));

    const chunk = 1000;
    for (let i = 0; i < items.length; i += chunk) {
      await prisma.jobItem.createMany({ data: items.slice(i, i + chunk) });
    }

    await enqueueInvite(job.id);
    await activity("campaigns", `Invite campaign ${campaign.id} created`, {
      targets: targets.length,
      sessions: body.sessionIds.length,
      safeDelay,
      safeDaily,
      safeHourly,
    });

    const plan = calculateInviteThroughput({
      sessionCount: body.sessionIds.length,
      dailyCapPerSession: safeDaily,
      delayMs: safeDelay,
      successRate: 0.35,
    });

    return reply.code(201).send({
      campaign,
      job,
      targetCount: targets.length,
      plan: {
        theoreticalPerDay: plan.theoreticalPerDay,
        expectedSuccessPerDay: plan.expectedSuccessPerDay,
        expectedFailsPerDay: plan.expectedFailsPerDay,
        actionsPerHour: plan.actionsPerHour,
        recommendedSessions: plan.recommendedSessionsForTarget(targets.length),
        eta: plan.etaIso(targets.length),
        hoursToDrainQueue:
          plan.actionsPerHour > 0
            ? Number((targets.length / plan.actionsPerHour).toFixed(2))
            : null,
        safeDelay,
        safeDaily,
        safeHourly,
      },
    });
  });

  app.post("/api/jobs/:id/pause", async (req) => {
    const { id } = req.params as { id: string };
    const job = await prisma.job.update({
      where: { id },
      data: { status: "paused" },
    });
    await activity("jobs", `Job ${id} paused`);
    return { job };
  });

  app.post("/api/jobs/:id/resume", async (req) => {
    const { id } = req.params as { id: string };
    const job = await prisma.job.update({
      where: { id },
      data: { status: "queued", error: null },
    });
    if (job.type === "scrape") await enqueueScrape(id);
    if (job.type === "invite") await enqueueInvite(id);
    await activity("jobs", `Job ${id} resumed`);
    return { job };
  });

  app.post("/api/jobs/:id/cancel", async (req) => {
    const { id } = req.params as { id: string };
    const job = await prisma.job.update({
      where: { id },
      data: { status: "cancelled", finishedAt: new Date() },
    });
    await prisma.jobItem.updateMany({
      where: { jobId: id, status: { in: ["pending", "running"] } },
      data: { status: "skipped", error: "cancelled" },
    });
    await activity("jobs", `Job ${id} cancelled`);
    return { job };
  });

  app.get("/api/planner/invite", async (req) => {
    const q = req.query as {
      sessions?: string;
      delayMs?: string;
      dailyCap?: string;
      targets?: string;
      successRate?: string;
    };
    const plan = calculateInviteThroughput({
      sessionCount: Number(q.sessions || 0),
      delayMs: Number(q.delayMs || 8000),
      dailyCapPerSession: Number(q.dailyCap || 40),
      successRate: Number(q.successRate || 0.35),
    });
    const targets = Number(q.targets || 0);
    return {
      plan: {
        theoreticalPerDay: plan.theoreticalPerDay,
        expectedSuccessPerDay: plan.expectedSuccessPerDay,
        expectedFailsPerDay: plan.expectedFailsPerDay,
        actionsPerHour: plan.actionsPerHour,
        recommendedSessions: plan.recommendedSessionsForTarget(targets),
        eta: plan.etaIso(targets),
        hoursToDrainQueue:
          plan.actionsPerHour > 0 ? Number((targets / plan.actionsPerHour).toFixed(2)) : null,
      },
    };
  });
}