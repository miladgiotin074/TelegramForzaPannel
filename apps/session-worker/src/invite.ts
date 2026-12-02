import {
  Api,
  bumpInviteCounter,
  canInvite,
  ensureActionGap,
  getClient,
  isFlood,
  markFlood,
  markPeerFlood,
  noteActionError,
  noteActionSuccess,
  pickBestInviteSession,
  withSessionLock,
} from "./client-pool.js";
import { prisma } from "./prisma.js";
import {
  adaptiveInviteDelay,
  getSafetyConfig,
  sleep,
} from "./safety.js";

function classifyError(message: string): {
  status: string;
  peerFlood?: boolean;
  fatalSession?: string;
} {
  const m = message.toUpperCase();
  if (m.includes("USER_PRIVACY") || m.includes("PRIVACY_RESTRICTED") || m.includes("PRIVACY")) {
    return { status: "privacy" };
  }
  if (m.includes("USER_ALREADY") || m.includes("ALREADY_PARTICIPANT")) return { status: "already" };
  if (m.includes("PEER_FLOOD")) return { status: "flood", peerFlood: true };
  if (m.includes("FROZEN")) return { status: "failed", fatalSession: "frozen" };
  if (m.includes("USER_BANNED") || m.includes("CHAT_MEMBER_ADD_FAILED")) return { status: "failed" };
  if (m.includes("USER_NOT_MUTUAL_CONTACT")) return { status: "privacy" };
  if (m.includes("FLOOD")) return { status: "flood" };
  return { status: "failed" };
}

async function claimNextItem(jobId: string) {
  const item = await prisma.jobItem.findFirst({
    where: { jobId, status: "pending" },
    orderBy: { createdAt: "asc" },
    include: { targetUser: true },
  });
  if (!item) return null;

  const claimed = await prisma.jobItem.updateMany({
    where: { id: item.id, status: "pending" },
    data: { status: "running", attempts: { increment: 1 } },
  });
  if (!claimed.count) return claimNextItem(jobId);
  return prisma.jobItem.findUniqueOrThrow({
    where: { id: item.id },
    include: { targetUser: true },
  });
}

async function inviteUser(
  client: Awaited<ReturnType<typeof getClient>>,
  destination: unknown,
  inputUser: unknown,
) {
  try {
    await client.invoke(
      new Api.channels.InviteToChannel({
        channel: destination as never,
        users: [inputUser as never],
      }),
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    if (message.includes("CHAT_ID_INVALID") || message.includes("CHANNEL_INVALID")) {
      await client.invoke(
        new Api.messages.AddChatUser({
          chatId: (destination as { id: number }).id as never,
          userId: inputUser as never,
          fwdLimit: 0,
        }),
      );
      return;
    }
    throw err;
  }
}

export async function runInviteJob(jobId: string) {
  const job = await prisma.job.findUniqueOrThrow({ where: { id: jobId } });
  if (job.status === "cancelled" || job.status === "paused") return;

  const payload = job.payload as {
    destination: string;
    sessionIds: string[];
    delayMs?: number;
    dailyCapPerSession?: number;
    hourlyCapPerSession?: number;
    stopOnFloodRatio?: number;
    stopOnPrivacyRatio?: number;
    restEveryNInvites?: number;
    restMs?: number;
    safeMode?: boolean;
  };

  const cfg = await getSafetyConfig();

  // Never allow campaign to push caps above safe defaults when safeMode is on.
  const dailyCap = Math.min(
    payload.dailyCapPerSession || cfg.dailyInviteCap,
    cfg.safeMode || payload.safeMode !== false ? cfg.dailyInviteCap : 200,
  );
  const hourlyCap = Math.min(
    payload.hourlyCapPerSession || cfg.hourlyInviteCap,
    cfg.safeMode || payload.safeMode !== false ? cfg.hourlyInviteCap : 60,
  );

  await prisma.session.updateMany({
    where: { id: { in: payload.sessionIds } },
    data: {
      dailyInviteCap: dailyCap,
      hourlyInviteCap: hourlyCap,
    },
  });

  await prisma.job.update({
    where: { id: jobId },
    data: { status: "running", startedAt: job.startedAt || new Date(), error: null },
  });

  const baseDelay = Math.max(payload.delayMs || cfg.inviteDelayMs, cfg.inviteDelayMs);
  const stopOnFloodRatio = payload.stopOnFloodRatio ?? cfg.stopOnFloodRatio;
  const stopOnPrivacyRatio = payload.stopOnPrivacyRatio ?? cfg.stopOnPrivacyRatio;
  const destCache = new Map<string, unknown>();

  let processed = 0;
  let floodHits = 0;
  let success = 0;
  let privacy = 0;
  let already = 0;
  let failed = 0;
  let unavailableLoops = 0;

  while (true) {
    const fresh = await prisma.job.findUniqueOrThrow({ where: { id: jobId } });
    if (fresh.status === "cancelled" || fresh.status === "paused") return;

    const item = await claimNextItem(jobId);
    if (!item || !item.targetUser) {
      const pendingLeft = await prisma.jobItem.count({ where: { jobId, status: "pending" } });
      if (pendingLeft > 0) {
        await prisma.job.update({
          where: { id: jobId },
          data: {
            status: "paused",
            error: "سشن سالم برای ادامه نمانده — بعد از cooldown/rest دوباره Resume کنید",
            progress: { processed, success, privacy, already, failed, floodHits, pendingLeft },
          },
        });
        return;
      }
      await prisma.job.update({
        where: { id: jobId },
        data: {
          status: "completed",
          finishedAt: new Date(),
          progress: { processed, success, privacy, already, failed, floodHits },
        },
      });
      return;
    }

    // Always rebalance to the healthiest session before acting.
    const best = await pickBestInviteSession(payload.sessionIds);
    if (!best) {
      await prisma.jobItem.update({
        where: { id: item.id },
        data: { status: "pending", error: "waiting_healthy_session" },
      });
      unavailableLoops += 1;
      if (unavailableLoops >= 3) {
        await prisma.job.update({
          where: { id: jobId },
          data: {
            status: "paused",
            error: "Auto-paused: هیچ سشن سالمی (cap/flood/cooldown) در دسترس نیست",
            progress: { processed, success, privacy, already, failed, floodHits },
          },
        });
        return;
      }
      await sleep(8_000);
      continue;
    }
    unavailableLoops = 0;

    if (item.sessionId !== best) {
      await prisma.jobItem.update({
        where: { id: item.id },
        data: { sessionId: best, error: "rebalanced_to_healthiest" },
      });
    }

    const sessionId = best;

    try {
      await withSessionLock(sessionId, async () => {
        const gate = await canInvite(sessionId);
        if (!gate.ok) throw new Error(`gate:${gate.reason}`);

        await ensureActionGap(sessionId);
        const client = await getClient(sessionId);

        let destination = destCache.get(sessionId);
        if (!destination) {
          destination = await client.getEntity(payload.destination);
          destCache.set(sessionId, destination);
          // small pause after resolve to look less robotic
          await sleep(800 + Math.floor(Math.random() * 1200));
        }

        const target = item.targetUser!;
        const preferUsernameOnly = cfg.safeMode || payload.safeMode !== false;
        if (!target.username && preferUsernameOnly) {
          await prisma.jobItem.update({
            where: { id: item.id },
            data: { status: "skipped", error: "no_username_safe_mode" },
          });
          return;
        }

        const inputUser = target.username
          ? await client.getInputEntity(target.username)
          : await client.getInputEntity(Number(target.tgUserId));
        await inviteUser(client, destination, inputUser);
        await bumpInviteCounter(sessionId);
        await noteActionSuccess(sessionId);

        await prisma.jobItem.update({
          where: { id: item.id },
          data: { status: "success", error: null, sessionId },
        });
        await prisma.targetUser.update({
          where: { id: target.id },
          data: { status: "invited" },
        });
        success += 1;
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "invite failed";

      if (message.startsWith("gate:")) {
        await prisma.jobItem.update({
          where: { id: item.id },
          data: { status: "pending", error: message },
        });
        continue;
      }

      if (message.includes("no_username_safe_mode")) {
        // already marked skipped
      } else if (isFlood(err)) {
        floodHits += 1;
        await markFlood(sessionId, err.seconds);
        await prisma.jobItem.update({
          where: { id: item.id },
          data: { status: "pending", error: `flood_${err.seconds}`, sessionId },
        });
      } else {
        const classified = classifyError(message);
        if (classified.peerFlood) {
          floodHits += 1;
          await markPeerFlood(sessionId);
        } else if (classified.fatalSession) {
          await prisma.session.update({
            where: { id: sessionId },
            data: { status: classified.fatalSession, lastError: message },
          });
        } else if (classified.status === "failed" || classified.status === "flood") {
          await noteActionError(sessionId, message);
        }

        await prisma.jobItem.update({
          where: { id: item.id },
          data: { status: classified.status, error: message, sessionId },
        });

        if (classified.status === "privacy" && item.targetUserId) {
          privacy += 1;
          await prisma.targetUser.update({
            where: { id: item.targetUserId },
            data: { status: "privacy_blocked" },
          });
        } else if (classified.status === "already" && item.targetUserId) {
          already += 1;
          await prisma.targetUser.update({
            where: { id: item.targetUserId },
            data: { status: "invited" },
          });
        } else if (classified.status === "flood") {
          floodHits += 1;
        } else if (classified.status !== "privacy" && classified.status !== "already") {
          failed += 1;
        }
      }
    }

    processed += 1;
    await prisma.job.update({
      where: { id: jobId },
      data: {
        progress: { processed, success, privacy, already, failed, floodHits },
      },
    });

    if (processed >= 10 && floodHits / processed >= stopOnFloodRatio) {
      await prisma.job.update({
        where: { id: jobId },
        data: {
          status: "paused",
          error: `Auto-paused برای حفظ سشن‌ها: flood ratio ${(floodHits / processed).toFixed(2)}`,
        },
      });
      return;
    }

    if (processed >= 12 && privacy / processed >= stopOnPrivacyRatio) {
      await prisma.job.update({
        where: { id: jobId },
        data: {
          status: "paused",
          error: `Auto-paused: privacy ratio بالا (${(privacy / processed).toFixed(2)}) — تارگت‌ها کیفیت پایینی دارند`,
        },
      });
      return;
    }

    const delay = adaptiveInviteDelay(
      baseDelay,
      { processed, privacy, failed, floodHits },
      cfg,
    );
    await sleep(delay);
  }
}