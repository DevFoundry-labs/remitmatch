import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requirePermission } from '../auth/context.js';
import { notFound } from '../lib/errors.js';
import { parse } from '../lib/validation.js';
import { editAllocation } from '../services/allocations.js';
import { approveRevision } from '../services/approvals.js';
import { createExport, getExportContent, type ExportFormat } from '../services/exports.js';
import { enqueueMatchingForOrg } from '../services/matching.js';

export async function workflowRoutes(app: FastifyInstance): Promise<void> {
  // Run matching across all pending payments. `wait` (default true) drains the job queue so
  // the result is immediately visible; the Job rows record the work either way.
  app.post('/matching/run', { preHandler: requirePermission('data:import') }, async (request) => {
    const orgId = request.orgCtx!.orgId;
    const q = request.query as { wait?: string };
    const queued = await enqueueMatchingForOrg(app.prisma, app.jobs, orgId);
    if (q.wait !== 'false') await app.jobs.drain();
    const stillQueued = await app.prisma.job.count({ where: { orgId, status: 'queued' } });
    const dead = await app.prisma.job.count({ where: { orgId, status: 'dead' } });
    return { queued, processed: queued - stillQueued, dead };
  });

  app.post('/payments/:id/rematch', { preHandler: requirePermission('allocation:edit') }, async (request) => {
    const orgId = request.orgCtx!.orgId;
    const { id } = request.params as { id: string };
    const payment = await app.prisma.payment.findFirst({ where: { id, orgId } });
    if (!payment) throw notFound('Payment not found');
    await app.prisma.payment.update({ where: { id }, data: { matchState: 'pending' } });
    await app.jobs.enqueue(orgId, 'match_payment', { paymentId: id });
    await app.jobs.drain();
    return { ok: true };
  });

  app.put('/payments/:id/allocation', { preHandler: requirePermission('allocation:edit') }, async (request) => {
    const { id } = request.params as { id: string };
    const body = parse(
      z.object({
        lines: z.array(z.object({ invoiceId: z.string(), amount: z.string() })),
        expectedRevisionNumber: z.number().int().optional(),
      }),
      request.body,
    );
    return editAllocation(app.prisma, {
      orgId: request.orgCtx!.orgId,
      actorId: request.authUser!.userId,
      paymentId: id,
      lines: body.lines,
      expectedRevisionNumber: body.expectedRevisionNumber,
    });
  });

  app.post('/revisions/:id/approve', { preHandler: requirePermission('allocation:approve') }, async (request) => {
    const { id } = request.params as { id: string };
    const body = parse(z.object({ digest: z.string() }), request.body);
    const approval = await approveRevision(app.prisma, {
      orgId: request.orgCtx!.orgId,
      actorId: request.authUser!.userId,
      revisionId: id,
      expectedDigest: body.digest,
    });
    return { approvalId: approval.id, approvedAt: approval.approvedAt };
  });

  app.post('/exports', { preHandler: requirePermission('export:create') }, async (request) => {
    const body = parse(
      z.object({
        format: z.enum(['csv', 'json']),
        name: z.string().optional(),
        idempotencyKey: z.string().optional(),
      }),
      request.body,
    );
    return createExport(app.prisma, {
      orgId: request.orgCtx!.orgId,
      actorId: request.authUser!.userId,
      format: body.format as ExportFormat,
      name: body.name,
      idempotencyKey: body.idempotencyKey,
    });
  });

  app.get('/exports', { preHandler: requirePermission('data:read') }, async (request) => {
    const batches = await app.prisma.exportBatch.findMany({
      where: { orgId: request.orgCtx!.orgId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return batches.map((b) => ({
      id: b.id,
      name: b.name,
      format: b.format,
      itemCount: b.itemCount,
      digest: b.digest,
      createdAt: b.createdAt,
    }));
  });

  app.get('/exports/:id/download', { preHandler: requirePermission('data:read') }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const out = await getExportContent(app.prisma, request.orgCtx!.orgId, id);
    reply.header('content-type', out.contentType);
    reply.header('content-disposition', `attachment; filename="${out.filename}"`);
    reply.header('x-content-digest', out.digest);
    reply.header('x-digest-verified', String(out.verified));
    return reply.send(out.content);
  });
}
