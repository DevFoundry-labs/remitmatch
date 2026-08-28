import { createHash } from 'node:crypto';
import { Money, toCsv } from '@remitmatch/core';
import type { Prisma, PrismaClient } from '@prisma/client';
import { appendAudit } from '../lib/audit.js';
import { conflict, notFound } from '../lib/errors.js';

export type ExportFormat = 'csv' | 'json';

export interface ExportRow {
  org_id: string;
  export_batch_id: string;
  payment_id: string;
  payment_external_id: string;
  payer_name: string;
  currency: string;
  payment_amount: string;
  invoice_id: string;
  invoice_reference: string;
  allocation_amount: string;
  residual: string;
  residual_type: string;
  revision_digest: string;
  approval_id: string;
  approved_by: string;
  approved_at: string;
}

const COLUMNS: (keyof ExportRow)[] = [
  'org_id',
  'export_batch_id',
  'payment_id',
  'payment_external_id',
  'payer_name',
  'currency',
  'payment_amount',
  'invoice_id',
  'invoice_reference',
  'allocation_amount',
  'residual',
  'residual_type',
  'revision_digest',
  'approval_id',
  'approved_by',
  'approved_at',
];

type RevisionWithAll = Prisma.AllocationRevisionGetPayload<{
  include: {
    lines: { include: { invoice: true } };
    approval: true;
    allocation: { include: { payment: true } };
  };
}>;

/** Approved, current, not-yet-exported revisions — the only things eligible to export. */
async function eligibleRevisions(
  prisma: PrismaClient | Prisma.TransactionClient,
  orgId: string,
): Promise<RevisionWithAll[]> {
  const revisions = await prisma.allocationRevision.findMany({
    where: { orgId, approval: { isNot: null }, exportItems: { none: {} } },
    include: {
      lines: { include: { invoice: true } },
      approval: true,
      allocation: { include: { payment: true } },
    },
  });
  // Keep only revisions that are still the current revision of their allocation.
  return revisions.filter((r) => r.allocation.currentRevisionId === r.id);
}

function buildRows(exportBatchId: string, revisions: RevisionWithAll[]): ExportRow[] {
  const rows: ExportRow[] = [];
  for (const rev of revisions) {
    const payment = rev.allocation.payment;
    for (const line of rev.lines) {
      rows.push({
        org_id: rev.orgId,
        export_batch_id: exportBatchId,
        payment_id: payment.id,
        payment_external_id: payment.externalId ?? '',
        payer_name: payment.payerName,
        currency: payment.currency,
        payment_amount: Money.fromMinor(payment.amountMinor, payment.currency).toString(),
        invoice_id: line.invoiceId,
        invoice_reference: line.invoice.reference,
        allocation_amount: Money.fromMinor(line.amountMinor, payment.currency).toString(),
        residual: Money.fromMinor(rev.residualMinor, payment.currency).toString(),
        residual_type: rev.residualType,
        revision_digest: rev.digest,
        approval_id: rev.approval!.id,
        approved_by: rev.approval!.approvedById,
        approved_at: rev.approval!.approvedAt.toISOString(),
      });
    }
  }
  // Deterministic ordering: by payment external id, then invoice id.
  rows.sort((a, b) =>
    a.payment_external_id.localeCompare(b.payment_external_id) ||
    a.payment_id.localeCompare(b.payment_id) ||
    a.invoice_id.localeCompare(b.invoice_id),
  );
  return rows;
}

/** Digest over the canonical row data (format-independent) for tamper-evidence + idempotency. */
function digestRows(rows: ExportRow[]): string {
  const canonical = rows.map((r) => COLUMNS.map((c) => r[c]));
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export function serialize(rows: ExportRow[], format: ExportFormat): string {
  if (format === 'json') return JSON.stringify(rows, null, 2) + '\n';
  return toCsv(COLUMNS as string[], rows as unknown as Array<Record<string, unknown>>);
}

/**
 * Create an export of all eligible approved allocations. Idempotent: repeating the call with
 * the same `idempotencyKey` returns the original batch instead of creating a duplicate.
 */
export async function createExport(
  prisma: PrismaClient,
  args: {
    orgId: string;
    actorId: string;
    format: ExportFormat;
    name?: string;
    idempotencyKey?: string;
  },
): Promise<{ batchId: string; digest: string; itemCount: number; idempotentReplay: boolean }> {
  if (args.idempotencyKey) {
    const existingKey = await prisma.idempotencyKey.findUnique({
      where: { orgId_scope_key: { orgId: args.orgId, scope: 'export', key: args.idempotencyKey } },
    });
    if (existingKey?.resultRef) {
      const batch = await prisma.exportBatch.findUnique({ where: { id: existingKey.resultRef } });
      if (batch) return { batchId: batch.id, digest: batch.digest, itemCount: batch.itemCount, idempotentReplay: true };
    }
  }

  return prisma.$transaction(async (tx) => {
    const revisions = await eligibleRevisions(tx as unknown as PrismaClient, args.orgId);
    if (revisions.length === 0) {
      throw conflict('nothing_to_export', 'There are no newly approved allocations to export');
    }
    const batch = await tx.exportBatch.create({
      data: {
        orgId: args.orgId,
        name: args.name ?? `export-${new Date().toISOString()}`,
        format: args.format,
        digest: 'pending',
        itemCount: revisions.length,
        createdById: args.actorId,
        idempotencyKey: args.idempotencyKey ?? null,
        items: { create: revisions.map((r) => ({ revisionId: r.id })) },
      },
    });
    const rows = buildRows(batch.id, revisions);
    const digest = digestRows(rows);
    await tx.exportBatch.update({ where: { id: batch.id }, data: { digest } });
    await tx.payment.updateMany({
      where: { id: { in: revisions.map((r) => r.allocation.paymentId) } },
      data: { status: 'exported' },
    });
    if (args.idempotencyKey) {
      await tx.idempotencyKey.create({
        data: { orgId: args.orgId, scope: 'export', key: args.idempotencyKey, resultRef: batch.id },
      });
    }
    await appendAudit(tx, {
      orgId: args.orgId,
      actorId: args.actorId,
      action: 'export.created',
      entityType: 'export_batch',
      entityId: batch.id,
      data: { format: args.format, itemCount: revisions.length, digest },
    });
    return { batchId: batch.id, digest, itemCount: revisions.length, idempotentReplay: false };
  });
}

/** Regenerate the export content deterministically and verify it still matches the digest. */
export async function getExportContent(
  prisma: PrismaClient,
  orgId: string,
  batchId: string,
): Promise<{ content: string; filename: string; contentType: string; digest: string; verified: boolean }> {
  const batch = await prisma.exportBatch.findFirst({ where: { id: batchId, orgId } });
  if (!batch) throw notFound('Export batch not found');
  const revisions = await prisma.allocationRevision.findMany({
    where: { orgId, exportItems: { some: { exportBatchId: batchId } } },
    include: {
      lines: { include: { invoice: true } },
      approval: true,
      allocation: { include: { payment: true } },
    },
  });
  const rows = buildRows(batchId, revisions);
  const digest = digestRows(rows);
  const format = batch.format as ExportFormat;
  const content = serialize(rows, format);
  return {
    content,
    filename: `${batch.name}.${format}`,
    contentType: format === 'json' ? 'application/json' : 'text/csv',
    digest,
    verified: digest === batch.digest,
  };
}
