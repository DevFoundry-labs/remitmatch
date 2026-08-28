import { createHash } from 'node:crypto';
import {
  Money,
  normalizeAlias,
  normalizeInvoiceRef,
  parseCsv,
  parseDateToIso,
} from '@remitmatch/core';
import type { Prisma, PrismaClient } from '@prisma/client';
import { appendAudit } from '../lib/audit.js';
import { badRequest } from '../lib/errors.js';

export type ImportKind = 'customers' | 'invoices' | 'payments' | 'remittance';

export interface RowResult {
  rowNumber: number;
  ok: boolean;
  message?: string;
}

export interface ImportSummary {
  kind: ImportKind;
  filename: string;
  digest: string;
  total: number;
  accepted: number;
  rejected: number;
  rows: RowResult[];
  idempotentReplay?: boolean;
  batchId?: string;
}

export function computeDigest(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

const REQUIRED_HEADERS: Record<ImportKind, string[]> = {
  customers: ['name'],
  invoices: ['external_id', 'reference', 'currency', 'amount'],
  payments: ['external_id', 'payer_name', 'currency', 'amount'],
  remittance: ['payment_external_id'],
};

function ensureHeaders(kind: ImportKind, headers: string[]): void {
  const missing = REQUIRED_HEADERS[kind].filter((h) => !headers.includes(h));
  if (missing.length > 0) {
    throw badRequest('missing_columns', `Missing required columns: ${missing.join(', ')}`);
  }
}

/** Validate a file and report per-row outcomes WITHOUT writing anything. */
export function previewImport(kind: ImportKind, filename: string, content: string): ImportSummary {
  const { headers, rows } = parseCsv(content);
  ensureHeaders(kind, headers);
  const results: RowResult[] = rows.map((row, i) => {
    const err = validateRow(kind, row);
    return { rowNumber: i + 2, ok: !err, ...(err ? { message: err } : {}) };
  });
  return {
    kind,
    filename,
    digest: computeDigest(content),
    total: rows.length,
    accepted: results.filter((r) => r.ok).length,
    rejected: results.filter((r) => !r.ok).length,
    rows: results,
  };
}

/** Validate + persist. Idempotent: an identical file (same digest) is never re-applied. */
export async function commitImport(
  prisma: PrismaClient,
  args: { orgId: string; actorId: string; kind: ImportKind; filename: string; content: string },
): Promise<ImportSummary> {
  const digest = computeDigest(args.content);
  const existing = await prisma.importBatch.findUnique({
    where: { orgId_digest: { orgId: args.orgId, digest } },
    include: { rows: true },
  });
  if (existing) {
    return {
      kind: args.kind,
      filename: existing.filename,
      digest,
      total: existing.rowCount,
      accepted: existing.rowCount - existing.errorCount,
      rejected: existing.errorCount,
      rows: existing.rows.map((r) => ({ rowNumber: r.rowNumber, ok: r.ok, ...(r.message ? { message: r.message } : {}) })),
      idempotentReplay: true,
      batchId: existing.id,
    };
  }

  const { headers, rows } = parseCsv(args.content);
  ensureHeaders(args.kind, headers);

  const rowResults: RowResult[] = [];
  let batchId: string | undefined;
  await prisma.$transaction(async (tx) => {
    for (let i = 0; i < rows.length; i += 1) {
      const rowNumber = i + 2; // header is line 1
      try {
        await applyRow(tx, args.orgId, args.kind, rows[i]!);
        rowResults.push({ rowNumber, ok: true });
      } catch (err) {
        rowResults.push({ rowNumber, ok: false, message: err instanceof Error ? err.message : String(err) });
      }
    }
    const errorCount = rowResults.filter((r) => !r.ok).length;
    const batch = await tx.importBatch.create({
      data: {
        orgId: args.orgId,
        kind: args.kind,
        filename: args.filename,
        digest,
        rowCount: rows.length,
        errorCount,
        createdById: args.actorId,
        rows: { create: rowResults.map((r) => ({ rowNumber: r.rowNumber, ok: r.ok, message: r.message ?? null })) },
      },
    });
    await appendAudit(tx, {
      orgId: args.orgId,
      actorId: args.actorId,
      action: 'import.committed',
      entityType: 'import_batch',
      entityId: batch.id,
      data: { kind: args.kind, accepted: rows.length - errorCount, rejected: errorCount },
    });
    batchId = batch.id;
  });

  return {
    kind: args.kind,
    filename: args.filename,
    digest,
    total: rows.length,
    accepted: rowResults.filter((r) => r.ok).length,
    rejected: rowResults.filter((r) => !r.ok).length,
    rows: rowResults,
    batchId,
  };
}

// ---- per-row validation & application ------------------------------------

function validateRow(kind: ImportKind, row: Record<string, string>): string | null {
  try {
    switch (kind) {
      case 'customers':
        if (!row.name?.trim()) return 'name is required';
        return null;
      case 'invoices':
        if (!row.external_id?.trim()) return 'external_id is required';
        if (!row.reference?.trim()) return 'reference is required';
        Money.parse(row.amount!, row.currency!);
        if (row.outstanding?.trim()) Money.parse(row.outstanding, row.currency!);
        return null;
      case 'payments':
        if (!row.external_id?.trim()) return 'external_id is required';
        if (!row.payer_name?.trim()) return 'payer_name is required';
        Money.parse(row.amount!, row.currency!);
        return null;
      case 'remittance':
        if (!row.payment_external_id?.trim()) return 'payment_external_id is required';
        return null;
      default:
        return 'unknown import kind';
    }
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

async function applyRow(
  tx: Prisma.TransactionClient,
  orgId: string,
  kind: ImportKind,
  row: Record<string, string>,
): Promise<void> {
  const invalid = validateRow(kind, row);
  if (invalid) throw new Error(invalid);

  switch (kind) {
    case 'customers': {
      const name = row.name!.trim();
      let customer = await tx.customer.findFirst({ where: { orgId, name } });
      if (!customer) customer = await tx.customer.create({ data: { orgId, name } });
      const aliasList = (row.aliases ?? '')
        .split(/[;|]/)
        .map((a) => a.trim())
        .filter((a) => a.length > 0);
      for (const alias of aliasList) {
        const normalized = normalizeAlias(alias);
        const exists = await tx.payerAlias.findFirst({ where: { orgId, customerId: customer.id, normalized } });
        if (!exists) await tx.payerAlias.create({ data: { orgId, customerId: customer.id, alias, normalized } });
      }
      return;
    }
    case 'invoices': {
      const currency = row.currency!.trim().toUpperCase();
      const amount = Money.parse(row.amount!, currency);
      const outstanding = row.outstanding?.trim() ? Money.parse(row.outstanding, currency) : amount;
      const customer = row.customer_name?.trim()
        ? await tx.customer.findFirst({ where: { orgId, name: row.customer_name.trim() } })
        : null;
      const data = {
        orgId,
        customerId: customer?.id ?? null,
        reference: row.reference!.trim(),
        normalizedRef: normalizeInvoiceRef(row.reference!),
        currency,
        amountMinor: amount.minor,
        outstandingMinor: outstanding.minor,
        issueDate: row.issue_date ? parseDateToIso(row.issue_date) : null,
        dueDate: row.due_date ? parseDateToIso(row.due_date) : null,
        externalId: row.external_id!.trim(),
      };
      await tx.invoice.upsert({
        where: { orgId_externalId: { orgId, externalId: data.externalId } },
        create: data,
        update: {
          customerId: data.customerId,
          reference: data.reference,
          normalizedRef: data.normalizedRef,
          currency: data.currency,
          amountMinor: data.amountMinor,
          outstandingMinor: data.outstandingMinor,
          issueDate: data.issueDate,
          dueDate: data.dueDate,
          version: { increment: 1 },
        },
      });
      return;
    }
    case 'payments': {
      const currency = row.currency!.trim().toUpperCase();
      const amount = Money.parse(row.amount!, currency);
      const statedCustomer = row.customer_name?.trim()
        ? await tx.customer.findFirst({ where: { orgId, name: row.customer_name.trim() } })
        : null;
      const data = {
        orgId,
        payerName: row.payer_name!.trim(),
        currency,
        amountMinor: amount.minor,
        valueDate: row.value_date ? parseDateToIso(row.value_date) : null,
        bankReference: row.bank_reference?.trim() || null,
        statedCustomerId: statedCustomer?.id ?? null,
        externalId: row.external_id!.trim(),
        matchState: 'pending',
        status: 'imported',
      };
      await tx.payment.upsert({
        where: { orgId_externalId: { orgId, externalId: data.externalId } },
        create: data,
        update: {
          payerName: data.payerName,
          currency: data.currency,
          amountMinor: data.amountMinor,
          valueDate: data.valueDate,
          bankReference: data.bankReference,
          statedCustomerId: data.statedCustomerId,
          matchState: 'pending',
          version: { increment: 1 },
        },
      });
      return;
    }
    case 'remittance': {
      const payment = await tx.payment.findUnique({
        where: { orgId_externalId: { orgId, externalId: row.payment_external_id!.trim() } },
      });
      if (!payment) throw new Error(`No payment with external_id ${row.payment_external_id}`);
      const amountMinor =
        row.amount?.trim() ? Money.parse(row.amount, payment.currency).minor : null;
      // Idempotent replace: a re-imported remittance line with the same ref replaces the old.
      const ref = row.reference?.trim() || null;
      if (ref) {
        await tx.remittanceLine.deleteMany({ where: { paymentId: payment.id, reference: ref } });
      }
      await tx.remittanceLine.create({
        data: { orgId, paymentId: payment.id, reference: ref, amountMinor, note: row.note?.trim() || null },
      });
      await tx.payment.update({ where: { id: payment.id }, data: { matchState: 'pending' } });
      return;
    }
    default:
      throw new Error('unknown import kind');
  }
}
