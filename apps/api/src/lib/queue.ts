import { Queue } from "bullmq";
import { QUEUE_NAMES } from "@forza/shared";
import { getRedis } from "./redis.js";

const connection = () => getRedis();

export const scrapeQueue = new Queue(QUEUE_NAMES.scrape, { connection: connection() });
export const inviteQueue = new Queue(QUEUE_NAMES.invite, { connection: connection() });
export const healthQueue = new Queue(QUEUE_NAMES.sessionHealth, {
  connection: connection(),
});
export const loginQueue = new Queue(QUEUE_NAMES.login, { connection: connection() });

export async function enqueueScrape(jobId: string) {
  await scrapeQueue.add("scrape", { jobId }, { jobId: `scrape-${jobId}`, removeOnComplete: 100, removeOnFail: 200 });
}

export async function enqueueInvite(jobId: string) {
  await inviteQueue.add("invite", { jobId }, { jobId: `invite-${jobId}`, removeOnComplete: 100, removeOnFail: 200 });
}

export async function enqueueHealth(sessionId: string) {
  await healthQueue.add(
    "health",
    { sessionId },
    { jobId: `health-${sessionId}-${Date.now()}`, removeOnComplete: 50, removeOnFail: 50 },
  );
}