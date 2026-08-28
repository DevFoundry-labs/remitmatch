import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth, requirePermission } from '../auth/context.js';
import { ROLES } from '../auth/rbac.js';
import { parse } from '../lib/validation.js';
import { appendAudit } from '../lib/audit.js';
import { addMember, createOrganization, getActivePolicy, listMembers } from '../services/orgs.js';

export async function orgRoutes(app: FastifyInstance): Promise<void> {
  app.post('/orgs', async (request) => {
    await requireAuth(request);
    const body = parse(
      z.object({ name: z.string().min(1), defaultCurrency: z.string().length(3).optional() }),
      request.body,
    );
    const org = await createOrganization(app.prisma, {
      name: body.name,
      defaultCurrency: body.defaultCurrency,
      ownerUserId: request.authUser!.userId,
    });
    return { id: org.id, name: org.name, defaultCurrency: org.defaultCurrency, role: 'admin' };
  });

  app.get('/orgs', async (request) => {
    await requireAuth(request);
    const memberships = await app.prisma.membership.findMany({
      where: { userId: request.authUser!.userId },
      include: { org: true },
    });
    return memberships.map((m) => ({
      id: m.orgId,
      name: m.org.name,
      defaultCurrency: m.org.defaultCurrency,
      role: m.role,
    }));
  });

  app.get('/members', { preHandler: requirePermission('data:read') }, async (request) => {
    return listMembers(app.prisma, request.orgCtx!.orgId);
  });

  app.post('/members', { preHandler: requirePermission('org:manage') }, async (request) => {
    const body = parse(
      z.object({
        email: z.string().email(),
        name: z.string().optional(),
        password: z.string().min(10).optional(),
        role: z.enum(ROLES),
      }),
      request.body,
    );
    return addMember(app.prisma, {
      orgId: request.orgCtx!.orgId,
      actorId: request.authUser!.userId,
      ...body,
    });
  });

  app.get('/policy', { preHandler: requirePermission('data:read') }, async (request) => {
    const p = await getActivePolicy(app.prisma, request.orgCtx!.orgId);
    return {
      version: p.version,
      feeToleranceMinor: p.feeToleranceMinor,
      shortfallToleranceMinor: p.shortfallToleranceMinor,
      maxSubsetInvoices: p.maxSubsetInvoices,
      segregationOfDuties: p.segregationOfDuties,
    };
  });

  app.put('/policy', { preHandler: requirePermission('org:manage') }, async (request) => {
    const body = parse(
      z.object({
        feeToleranceMinor: z.coerce.number().int().min(0).optional(),
        shortfallToleranceMinor: z.coerce.number().int().min(0).optional(),
        maxSubsetInvoices: z.coerce.number().int().min(1).max(30).optional(),
        segregationOfDuties: z.boolean().optional(),
      }),
      request.body,
    );
    const orgId = request.orgCtx!.orgId;
    const current = await getActivePolicy(app.prisma, orgId);
    const next = await app.prisma.$transaction(async (tx) => {
      await tx.matchingPolicy.update({ where: { id: current.id }, data: { active: false } });
      const created = await tx.matchingPolicy.create({
        data: {
          orgId,
          version: current.version + 1,
          feeToleranceMinor: BigInt(body.feeToleranceMinor ?? Number(current.feeToleranceMinor)),
          shortfallToleranceMinor: BigInt(body.shortfallToleranceMinor ?? Number(current.shortfallToleranceMinor)),
          maxSubsetInvoices: body.maxSubsetInvoices ?? current.maxSubsetInvoices,
          segregationOfDuties: body.segregationOfDuties ?? current.segregationOfDuties,
          active: true,
        },
      });
      await appendAudit(tx, {
        orgId,
        actorId: request.authUser!.userId,
        action: 'policy.updated',
        entityType: 'matching_policy',
        entityId: created.id,
        data: { version: created.version },
      });
      return created;
    });
    return { version: next.version };
  });
}
