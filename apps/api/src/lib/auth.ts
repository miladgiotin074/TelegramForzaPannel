import type { FastifyInstance, FastifyRequest } from "fastify";

export type AuthUser = { id: string; email: string; role: string };

export async function requireAuth(req: FastifyRequest) {
  const user = await req.jwtVerify<AuthUser>();
  return user;
}

export function registerAuth(app: FastifyInstance) {
  app.decorate("authenticate", async (req: FastifyRequest) => {
    await req.jwtVerify();
  });
}

declare module "fastify" {
  interface FastifyInstance {
    authenticate: (req: FastifyRequest) => Promise<void>;
  }
}