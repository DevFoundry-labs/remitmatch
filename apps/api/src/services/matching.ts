import {
  allocationDigest,
  matchPayment,
  Money,
  type AllocationLine as CoreAllocationLine,
  type Candidate,
  type ExceptionSignal,
  type MatchPolicy,
} from '@remitmatch/core';
import type { Prisma, PrismaClient } from '@prisma/client';
import { appendAudit } from '../lib/audit.js';
import { customerToRecord, invoiceToRecord, paymentToRecord } from './mappers.js';
import { getActivePolicy } from './orgs.js';

const SEVERITY: Record<string, string> = {
  currency_mismatch: 'high',
  invalid_amount: 'high',
  ambiguous_allocation: 'medium',
  ambiguous_customer: 'medium',
  unknown_payer: 'medium',
  unmatched_reference: 'medium',
  missing_remittance: 'low',
  overpayment: 'low',
  no_candidate: 'medium',
};

function policyFromDb(p: {
  feeToleranceMinor: bigint;
  shortfallToleranceMinor: bigint;
  maxSubsetInvoices: number;
}): MatchPolicy {
  return {
    feeToleranceMinor: p.feeToleranceMinor,
    shortfallToleranceMinor: p.shortfallToleranceMinor,
    maxSubsetInvoices: p.maxSubsetInvoices,
    maxSubsetNodes: 200_000,
    maxSubsetSolutions: 8,
    dateProximityDays: 45,
  };
}

/**
 * Run deterministic matching for one payment and persist the result: a fresh allocation
 * revision for the best candidate (if any), the exception signals as first-class Exception
 * rows, and an audit event. Safe to re-run (creates a new revision each time).
 */
export async function runMatchForPayment(
  prisma: PrismaClient,
  orgId: string,
  paymentId: string,
  actorId?: string,
): Promise<void> {
  const payment = await prisma.payment.findFirst({
    where: { id: paymentId, orgId },
    include: { remittanceLines: true },
  });
  if (!payment) throw new Error(`Payment ${paymentId} not found in org ${orgId}`);

  const [invoices, customers, policyRow] = await Promise.all([
    prisma.invoice.findMany({ where: { orgId, status: 'open' } }),
    prisma.customer.findMany({ where: { orgId }, include: { aliases: true } }),
    getActivePolicy(prisma, orgId),
  ]);

  const result = matchPayment({
    payment: paymentToRecord(payment, payment.remittanceLines),
    invoices: invoices.map(invoiceToRecord),
    customers: customers.map((c) => customerToRecord(c, c.aliases)),
    policy: policyFromDb(policyRow),
  });

  await prisma.$transaction(async (tx) => {
    // Ensure an Allocation aggregate exists for this payment.
    let allocation = await tx.allocation.findUnique({ where: { paymentId } });
    if (!allocation) allocation = await tx.allocation.create({ data: { orgId, paymentId } });

    const matchSnapshot = JSON.stringify(result);
    if (result.best) {
      await persistRevision(tx, {
        orgId,
        allocationId: allocation.id,
        actorId: actorId ?? null,
        candidate: result.best,
        currency: payment.currency,
      });
      await tx.payment.update({
        where: { id: paymentId },
        data: { matchState: 'matched', status: 'matched', lastMatchJson: matchSnapshot },
      });
    } else {
      await tx.payment.update({
        where: { id: paymentId },
        data: { matchState: 'no_match', status: 'exception', lastMatchJson: matchSnapshot },
      });
    }

    // Materialize exception signals as owned, inspectable Exception rows (dedupe open ones).
    for (const signal of result.exceptions) {
      await upsertException(tx, orgId, paymentId, signal);
    }

    await appendAudit(tx, {
      orgId,
      actorId: actorId ?? null,
      action: 'payment.matched',
      entityType: 'payment',
      entityId: paymentId,
      data: {
        best: result.best ? { strategy: result.best.strategy, confidence: result.best.confidence } : null,
        exceptions: result.exceptions.map((e) => e.code),
      },
    });
  });
}

export interface PersistRevisionArgs {
  orgId: string;
  allocationId: string;
  actorId: string | null;
  candidate: Candidate;
  currency: string;
}

/** Create the next allocation revision from a candidate (or an edited line set). */
export async function persistRevision(
  tx: Prisma.TransactionClient,
  args: PersistRevisionArgs,
): Promise<{ id: string; digest: string; revisionNumber: number }> {
  const last = await tx.allocationRevision.findFirst({
    where: { allocationId: args.allocationId },
    orderBy: { revisionNumber: 'desc' },
  });
  const revisionNumber = (last?.revisionNumber ?? 0) + 1;

  const coreLines: CoreAllocationLine[] = args.candidate.lines.map((l) => ({
    invoiceId: l.invoiceId,
    reference: l.reference,
    amount: l.amount,
    shortfall: l.shortfall,
  }));
  const digest = allocationDigest(
    args.allocationId,
    coreLines,
    args.candidate.residual,
  );

  const revision = await tx.allocationRevision.create({
    data: {
      orgId: args.orgId,
      allocationId: args.allocationId,
      revisionNumber,
      digest,
      residualMinor: args.candidate.residual.minor,
      residualType: args.candidate.residualType,
      confidence: args.candidate.confidence,
      strategy: args.candidate.strategy,
      evidenceJson: JSON.stringify(args.candidate.evidence),
      createdById: args.actorId,
      lines: {
        create: args.candidate.lines.map((l) => ({ invoiceId: l.invoiceId, amountMinor: l.amount.minor })),
      },
    },
  });
  await tx.allocation.update({ where: { id: args.allocationId }, data: { currentRevisionId: revision.id } });
  return { id: revision.id, digest, revisionNumber };
}

async function upsertException(
  tx: Prisma.TransactionClient,
  orgId: string,
  paymentId: string,
  signal: ExceptionSignal,
): Promise<void> {
  const open = await tx.exception.findFirst({
    where: { orgId, paymentId, code: signal.code, status: { in: ['open', 'in_progress'] } },
  });
  if (open) {
    await tx.exception.update({ where: { id: open.id }, data: { reason: signal.detail } });
    return;
  }
  await tx.exception.create({
    data: {
      orgId,
      paymentId,
      code: signal.code,
      reason: signal.detail,
      severity: SEVERITY[signal.code] ?? 'medium',
      status: 'open',
    },
  });
}

/** Enqueue matching jobs for every payment still pending in an org. Returns the count. */
export async function enqueueMatchingForOrg(
  prisma: PrismaClient,
  jobs: { enqueue: (orgId: string, type: string, payload: unknown) => Promise<unknown> },
  orgId: string,
): Promise<number> {
  const pending = await prisma.payment.findMany({
    where: { orgId, matchState: 'pending' },
    select: { id: true },
  });
  for (const p of pending) {
    await jobs.enqueue(orgId, 'match_payment', { paymentId: p.id });
  }
  return pending.length;
}

/** Money helper re-export so route handlers can format without importing core directly. */
export function formatMinor(minor: bigint, currency: string): string {
  return Money.fromMinor(minor, currency).toString();
}
