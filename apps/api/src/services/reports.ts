import type { PrismaClient } from '@prisma/client';

/** Operational metrics for an org. Counts only — no fabricated ROI or time-saved figures. */
export async function orgReport(prisma: PrismaClient, orgId: string) {
  const [byStatus, byConfidence, exceptionsByCode, exportCount, jobsByStatus, paymentCount] =
    await Promise.all([
      prisma.payment.groupBy({ by: ['status'], where: { orgId }, _count: true }),
      prisma.allocationRevision.groupBy({ by: ['confidence'], where: { orgId }, _count: true }),
      prisma.exception.groupBy({ by: ['code', 'status'], where: { orgId }, _count: true }),
      prisma.exportBatch.count({ where: { orgId } }),
      prisma.job.groupBy({ by: ['status'], where: { orgId }, _count: true }),
      prisma.payment.count({ where: { orgId } }),
    ]);

  const highConfidence = byConfidence.find((c) => c.confidence === 'high')?._count ?? 0;
  const totalRevisions = byConfidence.reduce((a, c) => a + (c._count as number), 0);

  return {
    paymentCount,
    paymentsByStatus: Object.fromEntries(byStatus.map((s) => [s.status, s._count])),
    revisionsByConfidence: Object.fromEntries(byConfidence.map((c) => [c.confidence, c._count])),
    straightThroughSuggestionRate: totalRevisions === 0 ? 0 : highConfidence / totalRevisions,
    exceptionsByCode: exceptionsByCode.map((e) => ({ code: e.code, status: e.status, count: e._count })),
    exportBatches: exportCount,
    jobsByStatus: Object.fromEntries(jobsByStatus.map((j) => [j.status, j._count])),
    note: 'Rates reflect suggestion quality only; every allocation still requires human approval.',
  };
}
