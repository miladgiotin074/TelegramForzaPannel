import type { FastifyInstance } from "fastify";
import bcrypt from "bcryptjs";
import { loginSchema } from "@forza/shared";
import { prisma } from "../lib/prisma.js";

export async function authRoutes(app: FastifyInstance) {
  app.post("/api/auth/login", async (req, reply) => {
    const body = loginSchema.parse(req.body);
    const admin = await prisma.admin.findUnique({ where: { email: body.email } });
    if (!admin || !(await bcrypt.compare(body.password, admin.passwordHash))) {
      return reply.code(401).send({ error: "Invalid credentials" });
    }
    const token = await reply.jwtSign({
      id: admin.id,
      email: admin.email,
      role: admin.role,
    });
    return { token, user: { id: admin.id, email: admin.email, role: admin.role } };
  });

  app.get("/api/auth/me", { preHandler: [app.authenticate] }, async (req) => {
    const user = req.user as { id: string; email: string; role: string };
    return { user };
  });
}