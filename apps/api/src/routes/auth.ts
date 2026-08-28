import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { clearSessionCookie, createSession, destroySession, requireAuth, setSessionCookie } from '../auth/context.js';
import { hashPassword, isAcceptablePassword, verifyPassword } from '../auth/passwords.js';
import { badRequest, conflict, unauthorized } from '../lib/errors.js';
import { parse } from '../lib/validation.js';

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post('/auth/register', async (request) => {
    const body = parse(
      z.object({ email: z.string().email(), name: z.string().min(1), password: z.string() }),
      request.body,
    );
    if (!isAcceptablePassword(body.password)) {
      throw badRequest('weak_password', 'Password must be at least 10 characters');
    }
    const existing = await app.prisma.user.findUnique({ where: { email: body.email } });
    if (existing) throw conflict('email_taken', 'An account with this email already exists');
    const user = await app.prisma.user.create({
      data: { email: body.email, name: body.name, passwordHash: await hashPassword(body.password) },
    });
    return { id: user.id, email: user.email, name: user.name };
  });

  app.post('/auth/login', async (request, reply) => {
    const body = parse(z.object({ email: z.string().email(), password: z.string() }), request.body);
    const user = await app.prisma.user.findUnique({ where: { email: body.email } });
    if (!user || !(await verifyPassword(body.password, user.passwordHash))) {
      throw unauthorized('Invalid email or password');
    }
    const token = await createSession(app.prisma, user.id);
    setSessionCookie(reply, token);
    const memberships = await app.prisma.membership.findMany({
      where: { userId: user.id },
      include: { org: true },
    });
    return {
      user: { id: user.id, email: user.email, name: user.name },
      memberships: memberships.map((m) => ({ orgId: m.orgId, orgName: m.org.name, role: m.role })),
    };
  });

  app.post('/auth/logout', async (request, reply) => {
    const token = request.cookies?.rm_session;
    if (token) await destroySession(app.prisma, token);
    clearSessionCookie(reply);
    return { ok: true };
  });

  app.get('/auth/me', async (request) => {
    await requireAuth(request);
    const userId = request.authUser!.userId;
    const memberships = await app.prisma.membership.findMany({
      where: { userId },
      include: { org: true },
    });
    return {
      user: request.authUser,
      memberships: memberships.map((m) => ({ orgId: m.orgId, orgName: m.org.name, role: m.role })),
    };
  });
}
