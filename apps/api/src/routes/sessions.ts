import type { FastifyInstance } from "fastify";
import {
  bulkImportSessionsSchema,
  importSessionSchema,
} from "@forza/shared";
import { prisma } from "../lib/prisma.js";
import { encryptSecret } from "../lib/crypto.js";
import { enqueueHealth } from "../lib/queue.js";
import { activity } from "../lib/log.js";

export async function sessionRoutes(app: FastifyInstance) {
  app.addHook("preHandler", app.authenticate);

  app.get("/api/sessions", async () => {
    const sessions = await prisma.session.findMany({
      orderBy: { createdAt: "desc" },
      include: { worker: true },
    });
    return {
      sessions: sessions.map((s) => ({
        ...s,
        sessionEnc: undefined,
        hasSession: Boolean(s.sessionEnc),
      })),
    };
  });

  app.get("/api/sessions/stats", async () => {
    const grouped = await prisma.session.groupBy({
      by: ["status"],
      _count: true,
    });
    const total = grouped.reduce((a, g) => a + g._count, 0);
    const byStatus = Object.fromEntries(grouped.map((g) => [g.status, g._count]));
    const active = byStatus.active ?? 0;
    const flood = byStatus.flood ?? 0;
    const limited = (byStatus.limited ?? 0) + (byStatus.frozen ?? 0) + (byStatus.dead ?? 0);
    return { total, active, flood, limited, byStatus };
  });

  app.post("/api/sessions/import", async (req, reply) => {
    const body = importSessionSchema.parse(req.body);
    let workerId: string | undefined;
    if (body.workerHost) {
      const w = await prisma.cfWorker.findUnique({ where: { host: body.workerHost } });
      workerId = w?.id;
    }
    const session = await prisma.session.create({
      data: {
        label: body.label || body.phone || "session",
        phone: body.phone,
        sessionEnc: encryptSecret(body.sessionString),
        role: body.role,
        dailyInviteCap: body.dailyInviteCap,
        hourlyInviteCap: body.hourlyInviteCap,
        status: "pending",
        workerId,
      },
    });
    await enqueueHealth(session.id);
    await activity("sessions", `Imported session ${session.id}`, { phone: body.phone });
    return reply.code(201).send({ session: { ...session, sessionEnc: undefined } });
  });

  app.post("/api/sessions/import-bulk", async (req, reply) => {
    const body = bulkImportSessionsSchema.parse(req.body);
    const created = [];
    for (const item of body.sessions) {
      let workerId: string | undefined;
      if (item.workerHost) {
        const w = await prisma.cfWorker.findUnique({ where: { host: item.workerHost } });
        workerId = w?.id;
      }
      const session = await prisma.session.create({
        data: {
          label: item.label || item.phone || "session",
          phone: item.phone,
          sessionEnc: encryptSecret(item.sessionString),
          role: item.role,
          dailyInviteCap: item.dailyInviteCap,
          hourlyInviteCap: item.hourlyInviteCap,
          status: "pending",
          workerId,
        },
      });
      await enqueueHealth(session.id);
      created.push(session.id);
    }
    await activity("sessions", `Bulk imported ${created.length} sessions`);
    return reply.code(201).send({ count: created.length, ids: created });
  });

  app.post("/api/sessions/:id/health", async (req) => {
    const { id } = req.params as { id: string };
    await enqueueHealth(id);
    return { ok: true };
  });

  app.post("/api/sessions/health-all", async () => {
    const sessions = await prisma.session.findMany({ select: { id: true } });
    for (const s of sessions) await enqueueHealth(s.id);
    return { ok: true, queued: sessions.length };
  });

  app.patch("/api/sessions/:id", async (req) => {
    const { id } = req.params as { id: string };
    const body = req.body as {
      label?: string;
      dailyInviteCap?: number;
      hourlyInviteCap?: number;
      role?: "invite" | "scrape" | "both";
      workerId?: string | null;
      status?: string;
    };
    const session = await prisma.session.update({
      where: { id },
      data: {
        label: body.label,
        dailyInviteCap: body.dailyInviteCap,
        hourlyInviteCap: body.hourlyInviteCap,
        role: body.role,
        workerId: body.workerId === undefined ? undefined : body.workerId,
        status: body.status,
      },
    });
    return { session: { ...session, sessionEnc: undefined } };
  });

  app.delete("/api/sessions/:id", async (req) => {
    const { id } = req.params as { id: string };
    await prisma.session.delete({ where: { id } });
    await activity("sessions", `Deleted session ${id}`);
    return { ok: true };
  });
}