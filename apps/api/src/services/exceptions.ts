import type { PrismaClient } from '@prisma/client';
import { appendAudit } from '../lib/audit.js';
import { badRequest, notFound } from '../lib/errors.js';

const STATUSES = ['open', 'in_progress', 'resolved', 'wont_fix'] as const;
type Status = (typeof STATUSES)[number];

export async function listExceptions(
  prisma: PrismaClient,
  orgId: string,
  filter: { status?: string; code?: string } = {},
) {
  return prisma.exception.findMany({
    where: {
      orgId,
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.code ? { code: filter.code } : {}),
    },
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    include: { notes: { orderBy: { createdAt: 'asc' } } },
  });
}

export async function assignException(
  prisma: PrismaClient,
  args: { orgId: string; actorId: string; exceptionId: string; ownerId: string | null },
) {
  const exc = await prisma.exception.findFirst({ where: { id: args.exceptionId, orgId: args.orgId } });
  if (!exc) throw notFound('Exception not found');
  if (args.ownerId) {
    const member = await prisma.membership.findUnique({
      where: { userId_orgId: { userId: args.ownerId, orgId: args.orgId } },
    });
    if (!member) throw badRequest('invalid_owner', 'Owner must be a member of the organization');
  }
  const updated = await prisma.exception.update({
    where: { id: exc.id },
    data: { ownerId: args.ownerId, status: exc.status === 'open' ? 'in_progress' : exc.status },
  });
  await appendAudit(prisma, {
    orgId: args.orgId,
    actorId: args.actorId,
    action: 'exception.assigned',
    entityType: 'exception',
    entityId: exc.id,
    data: { ownerId: args.ownerId },
  });
  return updated;
}

export async function addNote(
  prisma: PrismaClient,
  args: { orgId: string; actorId: string; exceptionId: string; body: string },
) {
  const exc = await prisma.exception.findFirst({ where: { id: args.exceptionId, orgId: args.orgId } });
  if (!exc) throw notFound('Exception not found');
  if (!args.body.trim()) throw badRequest('empty_note', 'Note body is required');
  return prisma.exceptionNote.create({
    data: { exceptionId: exc.id, authorId: args.actorId, body: args.body.trim() },
  });
}

export async function resolveException(
  prisma: PrismaClient,
  args: { orgId: string; actorId: string; exceptionId: string; status: Status; note?: string },
) {
  if (!STATUSES.includes(args.status)) throw badRequest('invalid_status', 'Unknown status');
  const exc = await prisma.exception.findFirst({ where: { id: args.exceptionId, orgId: args.orgId } });
  if (!exc) throw notFound('Exception not found');
  return prisma.$transaction(async (tx) => {
    if (args.note?.trim()) {
      await tx.exceptionNote.create({ data: { exceptionId: exc.id, authorId: args.actorId, body: args.note.trim() } });
    }
    const updated = await tx.exception.update({ where: { id: exc.id }, data: { status: args.status } });
    await appendAudit(tx, {
      orgId: args.orgId,
      actorId: args.actorId,
      action: 'exception.updated',
      entityType: 'exception',
      entityId: exc.id,
      data: { status: args.status },
    });
    return updated;
  });
}
