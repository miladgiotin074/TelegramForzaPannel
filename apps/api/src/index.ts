import { loadRootEnv } from "@forza/shared";
loadRootEnv();

import Fastify from "fastify";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import { authRoutes } from "./routes/auth.js";
import { sessionRoutes } from "./routes/sessions.js";
import { workerRoutes } from "./routes/workers.js";
import { targetRoutes } from "./routes/targets.js";
import { jobRoutes } from "./routes/jobs.js";
import { dashboardRoutes } from "./routes/dashboard.js";
import { registerAuth } from "./lib/auth.js";

const app = Fastify({ logger: true });
const port = Number(process.env.API_PORT || 4000);

await app.register(cors, {
  // Reflect request Origin (works with credentials; avoids * + credentials conflict)
  origin: true,
  credentials: true,
  methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
  exposedHeaders: ["Content-Disposition"],
});

await app.register(jwt, {
  secret: process.env.JWT_SECRET || "dev-secret-change-me",
});

registerAuth(app);

app.get("/api/health", async () => ({
  ok: true,
  service: "forza-api",
  time: new Date().toISOString(),
}));

await app.register(authRoutes);
await app.register(sessionRoutes);
await app.register(workerRoutes);
await app.register(targetRoutes);
await app.register(jobRoutes);
await app.register(dashboardRoutes);

app.setErrorHandler((err, _req, reply) => {
  const error = err as { statusCode?: number; message?: string };
  const status = error.statusCode || 500;
  const message = error.message || "Internal error";
  if (status >= 500) app.log.error(err);
  reply.code(status).send({ error: message });
});

await app.listen({ port, host: "0.0.0.0" });
console.log(`API listening on :${port}`);
