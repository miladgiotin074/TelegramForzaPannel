import { QUEUE_NAMES, loadRootEnv } from "@forza/shared";
loadRootEnv();

import { Worker } from "bullmq";
import { Redis } from "ioredis";
import { healthCheck } from "./client-pool.js";
import { runScrapeJob } from "./scrape.js";
import { runInviteJob } from "./invite.js";

const connection = new Redis(process.env.REDIS_URL || "redis://localhost:6379", {
  maxRetriesPerRequest: null,
});

function log(...args: unknown[]) {
  console.log(new Date().toISOString(), "[session-worker]", ...args);
}

const scrapeWorker = new Worker(
  QUEUE_NAMES.scrape,
  async (job) => {
    const jobId = String(job.data.jobId);
    log("scrape start", jobId);
    await runScrapeJob(jobId);
    log("scrape done", jobId);
  },
  { connection, concurrency: 1 },
);

const inviteWorker = new Worker(
  QUEUE_NAMES.invite,
  async (job) => {
    const jobId = String(job.data.jobId);
    log("invite start", jobId);
    await runInviteJob(jobId);
    log("invite done", jobId);
  },
  { connection, concurrency: 1 },
);

const healthWorker = new Worker(
  QUEUE_NAMES.sessionHealth,
  async (job) => {
    const sessionId = String(job.data.sessionId);
    log("health", sessionId);
    await healthCheck(sessionId);
  },
  { connection, concurrency: 2 },
);

for (const w of [scrapeWorker, inviteWorker, healthWorker]) {
  w.on("failed", (job, err) => {
    log("job failed", w.name, job?.id, err.message);
  });
}

log("workers online", {
  scrape: QUEUE_NAMES.scrape,
  invite: QUEUE_NAMES.invite,
  health: QUEUE_NAMES.sessionHealth,
  socks: `${process.env.SOCKS_HOST || "127.0.0.1"}:${process.env.SOCKS_PORT || 1080}`,
});

async function shutdown() {
  log("shutting down");
  await Promise.all([scrapeWorker.close(), inviteWorker.close(), healthWorker.close()]);
  await connection.quit();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);