import type { PrismaClient } from '@prisma/client';
import { appendAudit } from '../lib/audit.js';
import { conflict, forbidden, notFound } from '../lib/errors.js';
import { getActivePolicy } from './orgs.js';

/** Exception codes that block approval until resolved. */
const BLOCKING = new Set([
  'currency_mismatch',
  'invalid_amount',
  'ambiguous_allocation',
  'ambiguous_customer',
  'unmatched_reference',
  'no_candidate',
]);

/**
 * Approve an allocation revision. Approval is bound to the EXACT revision digest the
 * reviewer saw; it is rejected if the revision has been superseded (stale), if the digest no
 * longer matches, if blocking exceptions are open, or — under segregation-of-duties — if the
 * approver created the revision. Human approval can never be bypassed by any confidence tier.
 */
export async function approveRevision(
  prisma: PrismaClient,
  args: { orgId: string; actorId: string; revisionId: string; expectedDigest: string },
) {
  const revision = await prisma.allocationRevision.findFirst({
    where: { id: args.revisionId, orgId: args.orgId },
    include: { allocation: { include: { payment: true } }, approval: true },
  });
  if (!revision) throw notFound('Allocation revision not found');
  if (revision.approval) throw conflict('already_approved', 'This revision is already approved');

  // Must be the current revision (not superseded by a later edit).
  if (revision.allocation.currentRevisionId !== revision.id) {
    throw conflict('stale_revision', 'This revision has been superseded; review the latest revision');
  }
  // The digest the client approved must match exactly.
  if (args.expectedDigest !== revision.digest) {
    throw conflict('digest_mismatch', 'The allocation changed since it was reviewed; re-review before approving');
  }

  const policy = await getActivePolicy(prisma, args.orgId);
  if (policy.segregationOfDuties && revision.createdById && revision.createdById === args.actorId) {
    throw forbidden('Segregation of duties: you cannot approve an allocation you created');
  }

  const paymentId = revision.allocation.paymentId;
  const openBlocking = await prisma.exception.findFirst({
    where: { orgId: args.orgId, paymentId, status: { in: ['open', 'in_progress'] }, code: { in: [...BLOCKING] } },
  });
  if (openBlocking) {
    throw conflict('exceptions_open', `Resolve the "${openBlocking.code}" exception before approving`);
  }

  return prisma.$transaction(async (tx) => {
    const approval = await tx.approval.create({
      data: {
        orgId: args.orgId,
        revisionId: revision.id,
        digest: revision.digest,
        policyVersion: policy.version,
        approvedById: args.actorId,
      },
    });
    await tx.payment.update({ where: { id: paymentId }, data: { status: 'approved' } });
    await appendAudit(tx, {
      orgId: args.orgId,
      actorId: args.actorId,
      action: 'allocation.approved',
      entityType: 'approval',
      entityId: approval.id,
      data: { revisionId: revision.id, digest: revision.digest, policyVersion: policy.version },
    });
    return approval;
  });
}
