import { randomBytes } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { getConfig } from '../config.js';
import { badRequest, forbidden, unauthorized } from '../lib/errors.js';
import { can, isRole, type Permission } from './rbac.js';

const COOKIE = 'rm_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export async function createSession(prisma: PrismaClient, userId: string): Promise<string> {
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await prisma.session.create({ data: { token, userId, expiresAt } });
  return token;
}

export async function destroySession(prisma: PrismaClient, token: string): Promise<void> {
  await prisma.session.deleteMany({ where: { token } });
}

export function setSessionCookie(reply: FastifyReply, token: string): void {
  const cfg = getConfig();
  reply.setCookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: cfg.COOKIE_SECURE,
    path: '/',
    maxAge: SESSION_TTL_MS / 1000,
  });
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(COOKIE, { path: '/' });
}

export interface AuthUser {
  userId: string;
  email: string;
  name: string;
}

async function currentUser(request: FastifyRequest): Promise<AuthUser | null> {
  const token = request.cookies?.[COOKIE];
  if (!token) return null;
  const prisma = request.server.prisma;
  const session = await prisma.session.findUnique({ where: { token }, include: { user: true } });
  if (!session || session.expiresAt.getTime() < Date.now()) return null;
  return { userId: session.userId, email: session.user.email, name: session.user.name };
}

export async function requireAuth(request: FastifyRequest): Promise<void> {
  const user = await currentUser(request);
  if (!user) throw unauthorized();
  request.authUser = user;
}

/**
 * preHandler factory. Ensures the caller is authenticated, is a member of the organization
 * named in the `x-org-id` header, and (optionally) holds a permission for that org's role.
 * Sets `request.orgCtx` for downstream handlers. This is the single tenant-isolation choke
 * point: handlers must only ever query using `request.orgCtx.orgId`.
 */
export function requirePermission(permission?: Permission) {
  return async (request: FastifyRequest): Promise<void> => {
    await requireAuth(request);
    const header = request.headers['x-org-id'];
    const orgId = Array.isArray(header) ? header[0] : header;
    if (!orgId) throw badRequest('org_required', 'x-org-id header is required');
    const prisma = request.server.prisma;
    const membership = await prisma.membership.findUnique({
      where: { userId_orgId: { userId: request.authUser!.userId, orgId } },
    });
    if (!membership) throw forbidden('You are not a member of this organization');
    if (!isRole(membership.role)) throw forbidden('Invalid role');
    request.orgCtx = { orgId, role: membership.role };
    if (permission && !can(membership.role, permission)) {
      throw forbidden(`This action requires the "${permission}" permission`);
    }
  };
}
