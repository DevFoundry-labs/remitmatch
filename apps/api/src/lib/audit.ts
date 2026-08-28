import { createHash } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';

type Tx = PrismaClient | Prisma.TransactionClient;

export interface AuditInput {
  orgId: string;
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  data?: Record<string, unknown>;
}

const GENESIS = 'GENESIS';

function computeHash(parts: {
  orgId: string;
  seq: number;
  action: string;
  entityType: string;
  entityId: string | null;
  dataJson: string;
  prevHash: string;
}): string {
  return createHash('sha256')
    .update(
      [
        parts.orgId,
        parts.seq,
        parts.action,
        parts.entityType,
        parts.entityId ?? '',
        parts.dataJson,
        parts.prevHash,
      ].join(''),
    )
    .digest('hex');
}

/**
 * Append a tamper-evident audit event. Each org's events form a hash chain: an event's hash
 * covers the previous event's hash, so removing or editing any event breaks verification
 * downstream. Call inside the same transaction as the change being audited.
 */
export async function appendAudit(tx: Tx, input: AuditInput) {
  const last = await tx.auditEvent.findFirst({
    where: { orgId: input.orgId },
    orderBy: { seq: 'desc' },
  });
  const seq = (last?.seq ?? 0) + 1;
  const prevHash = last?.hash ?? GENESIS;
  const dataJson = JSON.stringify(input.data ?? {});
  const entityId = input.entityId ?? null;
  const hash = computeHash({
    orgId: input.orgId,
    seq,
    action: input.action,
    entityType: input.entityType,
    entityId,
    dataJson,
    prevHash,
  });
  return tx.auditEvent.create({
    data: {
      orgId: input.orgId,
      seq,
      actorId: input.actorId ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId,
      dataJson,
      prevHash,
      hash,
    },
  });
}

/** Verify an org's audit chain is intact. Returns the first broken seq, or null if valid. */
export async function verifyAuditChain(tx: Tx, orgId: string): Promise<number | null> {
  const events = await tx.auditEvent.findMany({ where: { orgId }, orderBy: { seq: 'asc' } });
  let prevHash = GENESIS;
  for (const e of events) {
    const expected = computeHash({
      orgId: e.orgId,
      seq: e.seq,
      action: e.action,
      entityType: e.entityType,
      entityId: e.entityId,
      dataJson: e.dataJson,
      prevHash,
    });
    if (expected !== e.hash || e.prevHash !== prevHash) return e.seq;
    prevHash = e.hash;
  }
  return null;
}
