import type { FastifyInstance } from "fastify";
import { upsertWorkerSchema } from "@forza/shared";
import { prisma } from "../lib/prisma.js";
import { activity } from "../lib/log.js";
import { getRedis } from "../lib/redis.js";

async function syncWorkersToRedis() {
  const workers = await prisma.cfWorker.findMany({ where: { enabled: true } });
  const payload = {
    hosts: workers.map((w) => w.host),
    tokens: Object.fromEntries(workers.map((w) => [w.host, w.token || ""])),
  };
  await getRedis().set("forza:cf-workers", JSON.stringify(payload));
}

export async function workerRoutes(app: FastifyInstance) {
  app.addHook("preHandler", app.authenticate);

  app.get("/api/workers", async () => {
    const workers = await prisma.cfWorker.findMany({
      orderBy: { createdAt: "desc" },
      include: { _count: { select: { sessions: true } } },
    });
    return { workers };
  });

  app.post("/api/workers", async (req, reply) => {
    const body = upsertWorkerSchema.parse(req.body);
    const worker = await prisma.cfWorker.upsert({
      where: { host: body.host },
      update: {
        label: body.label,
        token: body.token,
        weight: body.weight,
        enabled: body.enabled,
      },
      create: {
        host: body.host,
        label: body.label || body.host,
        token: body.token,
        weight: body.weight,
        enabled: body.enabled,
      },
    });
    await syncWorkersToRedis();
    await activity("workers", `Upserted CF worker ${worker.host}`);
    return reply.code(201).send({ worker });
  });

  app.post("/api/workers/:id/test", async (req) => {
    const { id } = req.params as { id: string };
    const worker = await prisma.cfWorker.findUniqueOrThrow({ where: { id } });
    const url = `https://${worker.host}/health`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      const ok = res.ok;
      const json = ok ? await res.json().catch(() => ({})) : null;
      await prisma.cfWorker.update({
        where: { id },
        data: {
          lastOkAt: ok ? new Date() : undefined,
          lastError: ok ? null : `HTTP ${res.status}`,
        },
      });
      return { ok, status: res.status, body: json };
    } catch (err) {
      const message = err instanceof Error ? err.message : "test failed";
      await prisma.cfWorker.update({
        where: { id },
        data: { lastError: message },
      });
      return { ok: false, error: message };
    }
  });

  app.delete("/api/workers/:id", async (req) => {
    const { id } = req.params as { id: string };
    await prisma.cfWorker.delete({ where: { id } });
    await syncWorkersToRedis();
    return { ok: true };
  });
}