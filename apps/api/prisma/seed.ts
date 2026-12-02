import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { DEFAULTS } from "@forza/shared";

const prisma = new PrismaClient();

async function main() {
  const email = process.env.ADMIN_EMAIL || "admin@forza.local";
  const password = process.env.ADMIN_PASSWORD || "ChangeMe123!";
  const hash = await bcrypt.hash(password, 10);

  await prisma.admin.upsert({
    where: { email },
    update: { passwordHash: hash },
    create: { email, passwordHash: hash, role: "admin" },
  });

  const safetyDefaults = {
    defaultInviteDelayMs: Number(process.env.DEFAULT_INVITE_DELAY_MS || DEFAULTS.inviteDelayMs),
    defaultScrapeDelayMs: Number(process.env.DEFAULT_SCRAPE_DELAY_MS || DEFAULTS.scrapeDelayMs),
    defaultDailyInviteCap: Number(process.env.DEFAULT_DAILY_INVITE_CAP || DEFAULTS.dailyInviteCap),
    defaultHourlyInviteCap: Number(process.env.DEFAULT_HOURLY_INVITE_CAP || DEFAULTS.hourlyInviteCap),
    floodSleepThreshold: Number(process.env.FLOOD_SLEEP_THRESHOLD || DEFAULTS.floodSleepThreshold),
    minActionGapMs: DEFAULTS.minActionGapMs,
    restEveryNInvites: DEFAULTS.restEveryNInvites,
    restMs: DEFAULTS.restMs,
    stopOnFloodRatio: DEFAULTS.stopOnFloodRatio,
    stopOnPrivacyRatio: DEFAULTS.stopOnPrivacyRatio,
    requireCfWorker: true,
    separateScrapeInviteSessions: true,
    safeMode: true,
  };

  const current = await prisma.setting.findUnique({ where: { id: "global" } });
  const merged = {
    ...safetyDefaults,
    ...((current?.data as Record<string, unknown>) || {}),
  };

  await prisma.setting.upsert({
    where: { id: "global" },
    update: { data: merged },
    create: { id: "global", data: merged },
  });

  const hosts = (process.env.CF_WORKER_HOSTS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  for (const host of hosts) {
    await prisma.cfWorker.upsert({
      where: { host },
      update: { enabled: true },
      create: {
        host,
        label: host,
        token: process.env.CF_WORKER_TOKEN || null,
        enabled: true,
      },
    });
  }

  console.log(`Seeded admin ${email} with safe-mode defaults`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });