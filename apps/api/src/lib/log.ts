import { prisma } from "./prisma.js";

export async function activity(
  scope: string,
  message: string,
  meta?: unknown,
  level: "info" | "warn" | "error" = "info",
) {
  await prisma.activityLog.create({
    data: {
      scope,
      message,
      level,
      meta: meta as object | undefined,
    },
  });
}