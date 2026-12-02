import type { FastifyInstance } from "fastify";
import { prisma } from "../lib/prisma.js";

function buildTargetWhere(q: {
  tag?: string;
  sourceGroupId?: string;
  search?: string;
  onlyWithUsername?: string;
  status?: string;
  statuses?: string;
}) {
  const where: Record<string, unknown> = { isBot: false };
  if (q.tag) where.tag = q.tag;
  if (q.sourceGroupId) where.sourceGroupId = q.sourceGroupId;
  if (q.onlyWithUsername === "true" || q.onlyWithUsername === "1") {
    where.username = { not: null };
  }
  if (q.status) where.status = q.status;
  if (q.statuses) where.status = { in: q.statuses.split(",").map((s) => s.trim()).filter(Boolean) };
  if (q.search) {
    where.OR = [
      { username: { contains: q.search, mode: "insensitive" } },
      { firstName: { contains: q.search, mode: "insensitive" } },
      { tgUserId: { contains: q.search } },
    ];
  }
  return where;
}

export async function targetRoutes(app: FastifyInstance) {
  app.addHook("preHandler", app.authenticate);

  app.get("/api/targets", async (req) => {
    const q = req.query as {
      tag?: string;
      sourceGroupId?: string;
      search?: string;
      onlyWithUsername?: string;
      status?: string;
      statuses?: string;
      page?: string;
      pageSize?: string;
    };
    const page = Math.max(1, Number(q.page || 1));
    const pageSize = Math.min(200, Math.max(1, Number(q.pageSize || 50)));
    const where = buildTargetWhere(q);

    const [total, items] = await Promise.all([
      prisma.targetUser.count({ where }),
      prisma.targetUser.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { sourceGroup: true },
      }),
    ]);

    return { total, page, pageSize, items, pages: Math.ceil(total / pageSize) };
  });

  app.get("/api/targets/preview", async (req) => {
    const q = req.query as {
      tag?: string;
      sourceGroupId?: string;
      onlyWithUsername?: string;
      statuses?: string;
      limit?: string;
    };
    const where = buildTargetWhere({
      tag: q.tag,
      sourceGroupId: q.sourceGroupId,
      onlyWithUsername: q.onlyWithUsername,
      statuses: q.statuses || "new,ready",
    });
    const total = await prisma.targetUser.count({ where });
    const limit = Number(q.limit || 0);
    return {
      total,
      usable: limit > 0 ? Math.min(total, limit) : total,
    };
  });

  app.get("/api/targets/stats", async () => {
    const [total, withUsername, bots, byTag, byStatus] = await Promise.all([
      prisma.targetUser.count(),
      prisma.targetUser.count({ where: { username: { not: null } } }),
      prisma.targetUser.count({ where: { isBot: true } }),
      prisma.targetUser.groupBy({ by: ["tag"], _count: true }),
      prisma.targetUser.groupBy({ by: ["status"], _count: true }),
    ]);
    return {
      total,
      withUsername,
      withoutUsername: total - withUsername,
      bots,
      humans: total - bots,
      byTag: byTag.map((t) => ({ tag: t.tag || "untagged", count: t._count })),
      byStatus: Object.fromEntries(byStatus.map((s) => [s.status, s._count])),
    };
  });

  app.get("/api/targets/export", async (req, reply) => {
    const q = req.query as {
      tag?: string;
      onlyWithUsername?: string;
      status?: string;
      statuses?: string;
      limit?: string;
    };
    const where = buildTargetWhere(q);
    const items = await prisma.targetUser.findMany({
      where,
      take: Math.min(100_000, Number(q.limit || 50_000)),
      orderBy: { createdAt: "asc" },
      include: { sourceGroup: true },
    });

    const lines = [
      "tgUserId,username,firstName,lastName,tag,status,source",
      ...items.map((t) =>
        [
          t.tgUserId,
          t.username || "",
          JSON.stringify(t.firstName || ""),
          JSON.stringify(t.lastName || ""),
          t.tag || "",
          t.status,
          t.sourceGroup?.username || t.sourceGroup?.title || "",
        ].join(","),
      ),
    ];

    reply.header("Content-Type", "text/csv; charset=utf-8");
    reply.header("Content-Disposition", 'attachment; filename="targets.csv"');
    return lines.join("\n");
  });

  app.delete("/api/targets", async (req) => {
    const body = req.body as { tag?: string; ids?: string[]; status?: string };
    if (body.ids?.length) {
      const result = await prisma.targetUser.deleteMany({
        where: { id: { in: body.ids } },
      });
      return { deleted: result.count };
    }
    if (body.tag) {
      const result = await prisma.targetUser.deleteMany({ where: { tag: body.tag } });
      return { deleted: result.count };
    }
    if (body.status) {
      const result = await prisma.targetUser.deleteMany({ where: { status: body.status } });
      return { deleted: result.count };
    }
    return { deleted: 0, error: "provide tag, status or ids" };
  });
}