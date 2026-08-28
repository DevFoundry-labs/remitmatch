import {
  Money,
  validateAllocation,
  type AllocationLine as CoreAllocationLine,
  type Candidate,
  type InvoiceRecord,
  type PaymentRecord,
} from '@remitmatch/core';
import type { PrismaClient } from '@prisma/client';
import { appendAudit } from '../lib/audit.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { invoiceToRecord } from './mappers.js';
import { persistRevision } from './matching.js';

export interface EditLineInput {
  invoiceId: string;
  amount: string; // decimal string in payment currency
}

/**
 * Replace the allocation for a payment with a human-edited line set. The edit is validated
 * against the finance invariants BEFORE it is saved (invalid allocations cannot be stored),
 * and it always creates a NEW revision — which supersedes any prior approval, forcing
 * re-approval. Optimistic concurrency: if `expectedRevisionNumber` no longer matches, the
 * edit is rejected so concurrent reviewers cannot silently clobber each other.
 */
export async function editAllocation(
  prisma: PrismaClient,
  args: {
    orgId: string;
    actorId: string;
    paymentId: string;
    lines: EditLineInput[];
    expectedRevisionNumber?: number;
  },
): Promise<{ revisionId: string; digest: string; revisionNumber: number }> {
  const payment = await prisma.payment.findFirst({ where: { id: args.paymentId, orgId: args.orgId } });
  if (!payment) throw notFound('Payment not found');

  const allocation = await prisma.allocation.findUnique({
    where: { paymentId: args.paymentId },
    include: { revisions: { orderBy: { revisionNumber: 'desc' }, take: 1 } },
  });
  if (!allocation) throw notFound('No allocation to edit; run matching first');

  const currentNumber = allocation.revisions[0]?.revisionNumber ?? 0;
  if (args.expectedRevisionNumber !== undefined && args.expectedRevisionNumber !== currentNumber) {
    throw conflict('revision_conflict', `Allocation changed (expected r${args.expectedRevisionNumber}, now r${currentNumber})`);
  }

  // Reject duplicate invoice ids up front.
  const ids = args.lines.map((l) => l.invoiceId);
  if (new Set(ids).size !== ids.length) throw badRequest('duplicate_line', 'An invoice appears more than once');

  const invoices = await prisma.invoice.findMany({ where: { orgId: args.orgId, id: { in: ids } } });
  const invoiceById = new Map(invoices.map((i) => [i.id, i]));
  const invoiceRecords = new Map<string, InvoiceRecord>();

  const coreLines: CoreAllocationLine[] = [];
  for (const line of args.lines) {
    const inv = invoiceById.get(line.invoiceId);
    if (!inv) throw badRequest('unknown_invoice', `Invoice ${line.invoiceId} not found`);
    if (inv.currency !== payment.currency) {
      throw badRequest('currency_mismatch', `Invoice ${inv.reference} is ${inv.currency}, payment is ${payment.currency}`);
    }
    const rec = invoiceToRecord(inv);
    invoiceRecords.set(inv.id, rec);
    const amount = Money.parse(line.amount, payment.currency);
    if (amount.isNegative()) throw badRequest('negative_amount', 'Allocation amount cannot be negative');
    coreLines.push({ invoiceId: inv.id, reference: inv.reference, amount, shortfall: rec.outstanding.subtract(amount) });
  }

  const paymentRecord: PaymentRecord = {
    id: payment.id,
    payerName: payment.payerName,
    currency: payment.currency,
    amount: Money.fromMinor(payment.amountMinor, payment.currency),
  };
  const allocatedTotal = coreLines.reduce((acc, l) => acc.add(l.amount), Money.zero(payment.currency));
  const residual = paymentRecord.amount.subtract(allocatedTotal);

  const violations = validateAllocation(paymentRecord, coreLines, invoiceRecords, residual);
  if (violations.length > 0) {
    throw badRequest(
      'invalid_allocation',
      'Allocation violates finance invariants',
      violations.map((v) => ({ path: v.code, message: v.detail })),
    );
  }

  const residualType = residual.isZero() ? 'none' : 'overpayment_or_unapplied';
  const candidate: Candidate = {
    strategy: 'manual',
    lines: coreLines,
    residual,
    residualType,
    confidence: 'review', // a human edit always requires (re)approval
    score: 0,
    customerId: null,
    evidence: [{ rule: 'manual_edit', detail: `edited by reviewer`, weight: 0 }],
  };

  const out = await prisma.$transaction(async (tx) => {
    const rev = await persistRevision(tx, {
      orgId: args.orgId,
      allocationId: allocation.id,
      actorId: args.actorId,
      candidate,
      currency: payment.currency,
    });
    await tx.payment.update({ where: { id: payment.id }, data: { status: 'review', version: { increment: 1 } } });
    await appendAudit(tx, {
      orgId: args.orgId,
      actorId: args.actorId,
      action: 'allocation.edited',
      entityType: 'allocation_revision',
      entityId: rev.id,
      data: { revisionNumber: rev.revisionNumber, lines: args.lines.length, residual: residual.toString() },
    });
    return rev;
  });
  return { revisionId: out.id, digest: out.digest, revisionNumber: out.revisionNumber };
}
