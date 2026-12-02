import { Api, canScrape, ensureActionGap, getClient, isFlood, markFlood, noteActionError, noteActionSuccess, withSessionLock } from "./client-pool.js";
import { prisma } from "./prisma.js";
import { getSafetyConfig, safeDelay, sleep } from "./safety.js";

type CollectedUser = {
  id: string;
  username?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  bot?: boolean;
  premium?: boolean;
};

export async function runScrapeJob(jobId: string) {
  const job = await prisma.job.findUniqueOrThrow({ where: { id: jobId } });
  if (job.status === "cancelled" || job.status === "paused") return;

  const payload = job.payload as {
    source: string;
    sessionIds: string[];
    onlyWithUsername?: boolean;
    excludeBots?: boolean;
    maxUsers?: number;
    tag?: string;
    delayMs?: number;
  };

  const cfg = await getSafetyConfig();

  await prisma.job.update({
    where: { id: jobId },
    data: { status: "running", startedAt: new Date(), error: null },
  });

  const sessionId = payload.sessionIds[0]!;
  const delayMs = Math.max(payload.delayMs || cfg.scrapeDelayMs, cfg.scrapeDelayMs);
  const maxUsers = payload.maxUsers || 3000;
  const pageSize = cfg.scrapePageSize;
  let collected = 0;

  const gate = await canScrape(sessionId);
  if (!gate.ok) {
    await prisma.job.update({
      where: { id: jobId },
      data: {
        status: "paused",
        error: `سشن scrape قابل استفاده نیست: ${gate.reason}`,
        finishedAt: new Date(),
      },
    });
    return;
  }

  try {
    await withSessionLock(sessionId, async () => {
      await ensureActionGap(sessionId);
      const client = await getClient(sessionId);
      const entity = await client.getEntity(payload.source);
      await sleep(1000 + Math.floor(Math.random() * 1500));

      const entityId = String((entity as unknown as { id: string | number | bigint }).id);
      const sourceGroup = await prisma.sourceGroup.create({
        data: {
          title: "title" in entity ? String(entity.title || "") : payload.source,
          username: "username" in entity ? ((entity.username as string) || null) : null,
          tgId: entityId,
        },
      });

      let offset = 0;
      const seen = new Set<string>();
      let useFallback = false;
      let emptyPages = 0;

      while (collected < maxUsers) {
        const fresh = await prisma.job.findUniqueOrThrow({ where: { id: jobId } });
        if (fresh.status === "cancelled" || fresh.status === "paused") break;

        let users: CollectedUser[] = [];

        if (!useFallback) {
          try {
            const res = await client.invoke(
              new Api.channels.GetParticipants({
                channel: entity,
                filter: new Api.ChannelParticipantsRecent(),
                offset,
                limit: pageSize,
                hash: 0 as never,
              }),
            );

            if (res instanceof Api.channels.ChannelParticipants) {
              const map = new Map(res.users.map((u) => [String(u.id), u]));
              for (const p of res.participants) {
                const uid = "userId" in p ? String(p.userId) : null;
                if (!uid) continue;
                const u = map.get(uid);
                if (!u || !(u instanceof Api.User)) continue;
                users.push({
                  id: uid,
                  username: u.username,
                  firstName: u.firstName,
                  lastName: u.lastName,
                  bot: Boolean(u.bot),
                  premium: Boolean(u.premium),
                });
              }
              if (!res.participants.length) {
                emptyPages += 1;
                if (emptyPages >= 2) break;
              } else {
                emptyPages = 0;
                offset += res.participants.length;
              }
            } else {
              break;
            }
          } catch (err) {
            if (isFlood(err)) {
              await markFlood(sessionId, err.seconds);
              throw err;
            }
            useFallback = true;
          }
        }

        if (useFallback) {
          // Message scan is heavier — keep it bounded and slower.
          let scanned = 0;
          for await (const msg of client.iterMessages(entity, {
            limit: Math.min(1500, maxUsers),
          })) {
            scanned += 1;
            if (scanned % 40 === 0) await sleep(safeDelay(delayMs, cfg.jitterRatio));
            const sender = await msg.getSender();
            if (!sender || !("id" in sender)) continue;
            const uid = String(sender.id);
            if (seen.has(uid)) continue;
            users.push({
              id: uid,
              username: "username" in sender ? (sender.username as string) : null,
              firstName: "firstName" in sender ? (sender.firstName as string) : null,
              lastName: "lastName" in sender ? (sender.lastName as string) : null,
              bot: "bot" in sender ? Boolean(sender.bot) : false,
              premium: "premium" in sender ? Boolean(sender.premium) : false,
            });
            if (users.length >= 300) break;
          }
        }

        for (const u of users) {
          if (seen.has(u.id)) continue;
          seen.add(u.id);
          if (payload.excludeBots !== false && u.bot) continue;
          if (payload.onlyWithUsername && !u.username) continue;

          await prisma.targetUser.upsert({
            where: { tgUserId: u.id },
            update: {
              username: u.username || null,
              firstName: u.firstName || null,
              lastName: u.lastName || null,
              isBot: Boolean(u.bot),
              isPremium: Boolean(u.premium),
              tag: payload.tag || undefined,
              sourceGroupId: sourceGroup.id,
              status: "ready",
            },
            create: {
              tgUserId: u.id,
              username: u.username || null,
              firstName: u.firstName || null,
              lastName: u.lastName || null,
              isBot: Boolean(u.bot),
              isPremium: Boolean(u.premium),
              tag: payload.tag || null,
              sourceGroupId: sourceGroup.id,
              status: "ready",
            },
          });
          collected += 1;
          if (collected >= maxUsers) break;
        }

        await prisma.job.update({
          where: { id: jobId },
          data: {
            progress: {
              collected,
              offset,
              mode: useFallback ? "messages" : "participants",
            },
          },
        });

        if (useFallback) break;
        await sleep(safeDelay(delayMs, cfg.jitterRatio));
      }

      await noteActionSuccess(sessionId);
    });

    await prisma.job.update({
      where: { id: jobId },
      data: {
        status: "completed",
        finishedAt: new Date(),
        progress: { collected },
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "scrape failed";
    await noteActionError(sessionId, message).catch(() => {});
    await prisma.job.update({
      where: { id: jobId },
      data: {
        status: "failed",
        error: message,
        finishedAt: new Date(),
        progress: { collected },
      },
    });
    throw err;
  }
}