import type { FastifyInstance } from 'fastify';
import { requirePermission } from '../auth/context.js';
import { verifyAuditChain } from '../lib/audit.js';
import { orgReport } from '../services/reports.js';

export async function auditRoutes(app: FastifyInstance): Promise<void> {
  app.get('/audit', { preHandler: requirePermission('data:read') }, async (request) => {
    const orgId = request.orgCtx!.orgId;
    const q = request.query as { entityType?: string; entityId?: string; limit?: string };
    const events = await app.prisma.auditEvent.findMany({
      where: {
        orgId,
        ...(q.entityType ? { entityType: q.entityType } : {}),
        ...(q.entityId ? { entityId: q.entityId } : {}),
      },
      orderBy: { seq: 'desc' },
      take: Math.min(Number(q.limit ?? 200), 500),
    });
    return events.map((e) => ({
      seq: e.seq,
      action: e.action,
      entityType: e.entityType,
      entityId: e.entityId,
      actorId: e.actorId,
      data: JSON.parse(e.dataJson),
      hash: e.hash,
      createdAt: e.createdAt,
    }));
  });

  app.get('/audit/verify', { preHandler: requirePermission('data:read') }, async (request) => {
    const brokenAt = await verifyAuditChain(app.prisma, request.orgCtx!.orgId);
    return { intact: brokenAt === null, brokenAtSeq: brokenAt };
  });

  app.get('/reports/summary', { preHandler: requirePermission('data:read') }, async (request) => {
    return orgReport(app.prisma, request.orgCtx!.orgId);
  });
}
