import type { PrismaClient } from '@prisma/client';
import { appendAudit } from '../lib/audit.js';
import { conflict, notFound } from '../lib/errors.js';
import { hashPassword } from '../auth/passwords.js';
import type { Role } from '../auth/rbac.js';

/** Create an organization, its default matching policy, and its first admin membership. */
export async function createOrganization(
  prisma: PrismaClient,
  input: { name: string; defaultCurrency?: string; ownerUserId: string },
) {
  return prisma.$transaction(async (tx) => {
    const org = await tx.organization.create({
      data: { name: input.name, defaultCurrency: input.defaultCurrency ?? 'USD' },
    });
    await tx.matchingPolicy.create({ data: { orgId: org.id, version: 1, active: true } });
    await tx.membership.create({ data: { orgId: org.id, userId: input.ownerUserId, role: 'admin' } });
    await appendAudit(tx, {
      orgId: org.id,
      actorId: input.ownerUserId,
      action: 'org.created',
      entityType: 'organization',
      entityId: org.id,
      data: { name: org.name },
    });
    return org;
  });
}

/** Admin-managed member creation: creates the user if needed and grants a role in the org. */
export async function addMember(
  prisma: PrismaClient,
  input: {
    orgId: string;
    actorId: string;
    email: string;
    name?: string;
    password?: string;
    role: Role;
  },
) {
  return prisma.$transaction(async (tx) => {
    let user = await tx.user.findUnique({ where: { email: input.email } });
    if (!user) {
      if (!input.password) {
        throw conflict('password_required', 'A password is required to create a new user');
      }
      user = await tx.user.create({
        data: {
          email: input.email,
          name: input.name ?? input.email,
          passwordHash: await hashPassword(input.password),
        },
      });
    }
    const existing = await tx.membership.findUnique({
      where: { userId_orgId: { userId: user.id, orgId: input.orgId } },
    });
    if (existing) throw conflict('already_member', 'User is already a member of this organization');
    const membership = await tx.membership.create({
      data: { userId: user.id, orgId: input.orgId, role: input.role },
    });
    await appendAudit(tx, {
      orgId: input.orgId,
      actorId: input.actorId,
      action: 'member.added',
      entityType: 'membership',
      entityId: membership.id,
      data: { email: input.email, role: input.role },
    });
    return { user: { id: user.id, email: user.email, name: user.name }, role: input.role };
  });
}

export async function listMembers(prisma: PrismaClient, orgId: string) {
  const memberships = await prisma.membership.findMany({
    where: { orgId },
    include: { user: true },
    orderBy: { role: 'asc' },
  });
  return memberships.map((m) => ({
    userId: m.userId,
    email: m.user.email,
    name: m.user.name,
    role: m.role,
  }));
}

export async function getActivePolicy(prisma: PrismaClient, orgId: string) {
  const policy = await prisma.matchingPolicy.findFirst({
    where: { orgId, active: true },
    orderBy: { version: 'desc' },
  });
  if (!policy) throw notFound('No active matching policy');
  return policy;
}
