import { RedisMemoryServer } from "redis-memory-server";

const port = Number(process.env.REDIS_PORT || 6380);
const redis = new RedisMemoryServer({
  instance: { port },
});

try {
  await redis.start();
  const realPort = await redis.getPort();
  const host = await redis.getHost();
  console.log(`[dev-redis] OK redis://${host}:${realPort}`);
} catch (err) {
  console.error("[dev-redis] failed", err);
  process.exit(1);
}

process.on("SIGINT", async () => {
  await redis.stop();
  process.exit(0);
});
process.on("SIGTERM", async () => {
  await redis.stop();
  process.exit(0);
});

setInterval(() => {}, 60_000);