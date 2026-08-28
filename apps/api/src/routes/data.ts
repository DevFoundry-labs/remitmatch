import type { FastifyInstance } from 'fastify';
import { requirePermission } from '../auth/context.js';
import { notFound } from '../lib/errors.js';

export async function dataRoutes(app: FastifyInstance): Promise<void> {
  app.get('/customers', { preHandler: requirePermission('data:read') }, async (request) => {
    const orgId = request.orgCtx!.orgId;
    const customers = await app.prisma.customer.findMany({
      where: { orgId },
      include: { aliases: true, _count: { select: { invoices: true } } },
      orderBy: { name: 'asc' },
    });
    return customers.map((c) => ({
      id: c.id,
      name: c.name,
      aliases: c.aliases.map((a) => a.alias),
      invoiceCount: c._count.invoices,
    }));
  });

  app.get('/invoices', { preHandler: requirePermission('data:read') }, async (request) => {
    const orgId = request.orgCtx!.orgId;
    const q = request.query as { status?: string };
    const invoices = await app.prisma.invoice.findMany({
      where: { orgId, ...(q.status ? { status: q.status } : {}) },
      orderBy: { reference: 'asc' },
      take: 500,
    });
    return invoices.map((i) => ({
      id: i.id,
      reference: i.reference,
      currency: i.currency,
      amountMinor: i.amountMinor,
      outstandingMinor: i.outstandingMinor,
      status: i.status,
      dueDate: i.dueDate,
      customerId: i.customerId,
    }));
  });

  app.get('/payments', { preHandler: requirePermission('data:read') }, async (request) => {
    const orgId = request.orgCtx!.orgId;
    const q = request.query as { status?: string; q?: string };
    const payments = await app.prisma.payment.findMany({
      where: {
        orgId,
        ...(q.status ? { status: q.status } : {}),
        ...(q.q
          ? { OR: [{ payerName: { contains: q.q } }, { bankReference: { contains: q.q } }, { externalId: { contains: q.q } }] }
          : {}),
      },
      include: { allocation: { include: { revisions: { orderBy: { revisionNumber: 'desc' }, take: 1 } } } },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    return payments.map((p) => {
      const rev = p.allocation?.revisions[0];
      return {
        id: p.id,
        payerName: p.payerName,
        currency: p.currency,
        amountMinor: p.amountMinor,
        valueDate: p.valueDate,
        externalId: p.externalId,
        status: p.status,
        matchState: p.matchState,
        confidence: rev?.confidence ?? null,
        revisionNumber: rev?.revisionNumber ?? null,
      };
    });
  });

  app.get('/payments/:id', { preHandler: requirePermission('data:read') }, async (request) => {
    const orgId = request.orgCtx!.orgId;
    const { id } = request.params as { id: string };
    const payment = await app.prisma.payment.findFirst({
      where: { id, orgId },
      include: {
        remittanceLines: true,
        allocation: {
          include: {
            revisions: {
              orderBy: { revisionNumber: 'desc' },
              include: { lines: { include: { invoice: true } }, approval: true },
            },
          },
        },
      },
    });
    if (!payment) throw notFound('Payment not found');

    const exceptions = await app.prisma.exception.findMany({
      where: { orgId, paymentId: id },
      include: { notes: { orderBy: { createdAt: 'asc' } } },
      orderBy: { createdAt: 'desc' },
    });

    const current = payment.allocation?.revisions.find(
      (r) => r.id === payment.allocation?.currentRevisionId,
    );

    return {
      payment: {
        id: payment.id,
        payerName: payment.payerName,
        currency: payment.currency,
        amountMinor: payment.amountMinor,
        valueDate: payment.valueDate,
        bankReference: payment.bankReference,
        externalId: payment.externalId,
        status: payment.status,
        matchState: payment.matchState,
      },
      remittanceLines: payment.remittanceLines.map((r) => ({
        reference: r.reference,
        amountMinor: r.amountMinor,
        note: r.note,
      })),
      currentRevision: current
        ? {
            id: current.id,
            revisionNumber: current.revisionNumber,
            digest: current.digest,
            confidence: current.confidence,
            residualMinor: current.residualMinor,
            residualType: current.residualType,
            strategy: current.strategy,
            approved: !!current.approval,
            evidence: JSON.parse(current.evidenceJson),
            lines: current.lines.map((l) => ({
              invoiceId: l.invoiceId,
              reference: l.invoice.reference,
              amountMinor: l.amountMinor,
              outstandingMinor: l.invoice.outstandingMinor,
            })),
          }
        : null,
      revisions:
        payment.allocation?.revisions.map((r) => ({
          id: r.id,
          revisionNumber: r.revisionNumber,
          confidence: r.confidence,
          approved: !!r.approval,
          isCurrent: r.id === payment.allocation?.currentRevisionId,
        })) ?? [],
      lastMatch: safeParse(payment.lastMatchJson),
      exceptions: exceptions.map((e) => ({
        id: e.id,
        code: e.code,
        severity: e.severity,
        reason: e.reason,
        status: e.status,
        ownerId: e.ownerId,
        notes: e.notes.map((n) => ({ body: n.body, authorId: n.authorId, createdAt: n.createdAt })),
      })),
    };
  });
}

function safeParse(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}
