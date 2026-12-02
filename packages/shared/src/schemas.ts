import { z } from "zod";
import { DEFAULTS } from "./constants.js";

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

export const importSessionSchema = z.object({
  label: z.string().min(1).max(120).optional(),
  sessionString: z.string().min(10),
  phone: z.string().optional(),
  workerHost: z.string().optional(),
  role: z.enum(["invite", "scrape", "both"]).default("both"),
  dailyInviteCap: z.number().int().min(1).max(200).default(DEFAULTS.dailyInviteCap),
  hourlyInviteCap: z.number().int().min(1).max(60).default(DEFAULTS.hourlyInviteCap),
});

export const bulkImportSessionsSchema = z.object({
  sessions: z.array(importSessionSchema).min(1).max(500),
});

export const startLoginSchema = z.object({
  phone: z.string().min(7).max(20),
  label: z.string().optional(),
  workerHost: z.string().optional(),
});

export const completeLoginSchema = z.object({
  loginId: z.string().min(1),
  code: z.string().min(1).optional(),
  password: z.string().optional(),
});

export const createScrapeJobSchema = z.object({
  source: z.string().min(2),
  sessionIds: z.array(z.string()).min(1),
  onlyWithUsername: z.boolean().default(false),
  excludeBots: z.boolean().default(true),
  maxUsers: z.number().int().min(1).max(200_000).default(3000),
  tag: z.string().max(80).optional(),
  delayMs: z.number().int().min(1500).max(60_000).default(DEFAULTS.scrapeDelayMs),
});

export const createInviteCampaignSchema = z.object({
  name: z.string().min(2).max(120),
  destination: z.string().min(2),
  sessionIds: z.array(z.string()).min(1),
  targetFilter: z
    .object({
      tag: z.string().optional(),
      sourceGroupId: z.string().optional(),
      onlyWithUsername: z.boolean().optional(),
      statuses: z.array(z.string()).optional(),
      limit: z.number().int().min(1).max(200_000).optional(),
    })
    .default({}),
  delayMs: z.number().int().min(8_000).max(300_000).default(DEFAULTS.inviteDelayMs),
  dailyCapPerSession: z.number().int().min(1).max(200).default(DEFAULTS.dailyInviteCap),
  hourlyCapPerSession: z.number().int().min(1).max(60).default(DEFAULTS.hourlyInviteCap),
  stopOnFloodRatio: z.number().min(0.05).max(1).default(DEFAULTS.stopOnFloodRatio),
  stopOnPrivacyRatio: z.number().min(0.2).max(1).default(DEFAULTS.stopOnPrivacyRatio),
  restEveryNInvites: z.number().int().min(1).max(50).default(DEFAULTS.restEveryNInvites),
  restMs: z.number().int().min(30_000).max(30 * 60_000).default(DEFAULTS.restMs),
  safeMode: z.boolean().default(true),
});

export const upsertWorkerSchema = z.object({
  host: z.string().min(3),
  label: z.string().optional(),
  token: z.string().optional(),
  weight: z.number().int().min(1).max(100).default(1),
  enabled: z.boolean().default(true),
});

export const settingsUpdateSchema = z.object({
  defaultInviteDelayMs: z.number().int().min(8_000).max(300_000).optional(),
  defaultScrapeDelayMs: z.number().int().min(1500).max(60_000).optional(),
  defaultDailyInviteCap: z.number().int().min(1).max(200).optional(),
  defaultHourlyInviteCap: z.number().int().min(1).max(60).optional(),
  floodSleepThreshold: z.number().int().min(0).max(300).optional(),
  minActionGapMs: z.number().int().min(5_000).max(120_000).optional(),
  restEveryNInvites: z.number().int().min(1).max(50).optional(),
  restMs: z.number().int().min(30_000).max(30 * 60_000).optional(),
  stopOnFloodRatio: z.number().min(0.05).max(1).optional(),
  stopOnPrivacyRatio: z.number().min(0.2).max(1).optional(),
  requireCfWorker: z.boolean().optional(),
  separateScrapeInviteSessions: z.boolean().optional(),
  safeMode: z.boolean().optional(),
});