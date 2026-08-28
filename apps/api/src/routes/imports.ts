import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requirePermission } from '../auth/context.js';
import { notFound } from '../lib/errors.js';
import { parse } from '../lib/validation.js';
import { commitImport, previewImport, type ImportKind } from '../services/imports.js';
import { enqueueMatchingForOrg } from '../services/matching.js';

const kindSchema = z.enum(['customers', 'invoices', 'payments', 'remittance']);
const importBody = z.object({
  kind: kindSchema,
  filename: z.string().min(1),
  content: z.string(),
});

export async function importRoutes(app: FastifyInstance): Promise<void> {
  app.post('/imports/preview', { preHandler: requirePermission('data:import') }, async (request) => {
    const body = parse(importBody, request.body);
    return previewImport(body.kind as ImportKind, body.filename, body.content);
  });

  app.post('/imports', { preHandler: requirePermission('data:import') }, async (request) => {
    const body = parse(importBody, request.body);
    const summary = await commitImport(app.prisma, {
      orgId: request.orgCtx!.orgId,
      actorId: request.authUser!.userId,
      kind: body.kind as ImportKind,
      filename: body.filename,
      content: body.content,
    });
    // Payments/remittance/invoice changes can affect matching; queue pending payments.
    let queued = 0;
    if (!summary.idempotentReplay) {
      queued = await enqueueMatchingForOrg(app.prisma, app.jobs, request.orgCtx!.orgId);
    }
    return { ...summary, matchingQueued: queued };
  });

  app.get('/imports', { preHandler: requirePermission('data:read') }, async (request) => {
    const batches = await app.prisma.importBatch.findMany({
      where: { orgId: request.orgCtx!.orgId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return batches.map((b) => ({
      id: b.id,
      kind: b.kind,
      filename: b.filename,
      rowCount: b.rowCount,
      errorCount: b.errorCount,
      createdAt: b.createdAt,
    }));
  });

  app.get('/imports/:id', { preHandler: requirePermission('data:read') }, async (request) => {
    const { id } = request.params as { id: string };
    const batch = await app.prisma.importBatch.findFirst({
      where: { id, orgId: request.orgCtx!.orgId },
      include: { rows: { orderBy: { rowNumber: 'asc' } } },
    });
    if (!batch) throw notFound('Import batch not found');
    return {
      id: batch.id,
      kind: batch.kind,
      filename: batch.filename,
      rowCount: batch.rowCount,
      errorCount: batch.errorCount,
      rows: batch.rows.map((r) => ({ rowNumber: r.rowNumber, ok: r.ok, message: r.message })),
    };
  });
}
