import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requirePermission } from '../auth/context.js';
import { parse } from '../lib/validation.js';
import { addNote, assignException, listExceptions, resolveException } from '../services/exceptions.js';

export async function exceptionRoutes(app: FastifyInstance): Promise<void> {
  app.get('/exceptions', { preHandler: requirePermission('data:read') }, async (request) => {
    const q = request.query as { status?: string; code?: string };
    return listExceptions(app.prisma, request.orgCtx!.orgId, q);
  });

  app.post('/exceptions/:id/assign', { preHandler: requirePermission('exception:manage') }, async (request) => {
    const { id } = request.params as { id: string };
    const body = parse(z.object({ ownerId: z.string().nullable() }), request.body);
    return assignException(app.prisma, {
      orgId: request.orgCtx!.orgId,
      actorId: request.authUser!.userId,
      exceptionId: id,
      ownerId: body.ownerId,
    });
  });

  app.post('/exceptions/:id/notes', { preHandler: requirePermission('exception:manage') }, async (request) => {
    const { id } = request.params as { id: string };
    const body = parse(z.object({ body: z.string().min(1) }), request.body);
    return addNote(app.prisma, {
      orgId: request.orgCtx!.orgId,
      actorId: request.authUser!.userId,
      exceptionId: id,
      body: body.body,
    });
  });

  app.post('/exceptions/:id/resolve', { preHandler: requirePermission('exception:resolve') }, async (request) => {
    const { id } = request.params as { id: string };
    const body = parse(
      z.object({ status: z.enum(['open', 'in_progress', 'resolved', 'wont_fix']), note: z.string().optional() }),
      request.body,
    );
    return resolveException(app.prisma, {
      orgId: request.orgCtx!.orgId,
      actorId: request.authUser!.userId,
      exceptionId: id,
      status: body.status,
      note: body.note,
    });
  });
}
