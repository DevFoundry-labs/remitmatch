import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authHeaders, makeApp, type TestApp } from './helpers.js';
import { getPaymentByExternalId, seedWorkflow, type Workflow } from './fixtures.js';

let t: TestApp;
let wf: Workflow;

beforeAll(async () => {
  t = await makeApp();
  wf = await seedWorkflow(t.app, 'Approval Org');
});
afterAll(async () => {
  await t.close();
});

describe('matching produces explainable suggestions', () => {
  it('PAY-1: exact reference => high confidence, fully applied, with evidence', async () => {
    const detail = await getPaymentByExternalId(t.app, wf.accountant.cookie, wf.orgId, 'PAY-1');
    expect(detail.currentRevision).not.toBeNull();
    expect(detail.currentRevision.confidence).toBe('high');
    expect(detail.currentRevision.residualMinor).toBe('0');
    const rules = detail.currentRevision.evidence.map((e: { rule: string }) => e.rule);
    expect(rules).toContain('exact_reference_match');
  });

  it('PAY-3: unknown payer => exception, no auto suggestion', async () => {
    const detail = await getPaymentByExternalId(t.app, wf.accountant.cookie, wf.orgId, 'PAY-3');
    const codes = detail.exceptions.map((e: { code: string }) => e.code);
    expect(codes).toContain('unknown_payer');
  });
});

describe('approval is revision-bound and cannot be bypassed', () => {
  it('rejects a wrong digest, then approves the exact revision', async () => {
    const detail = await getPaymentByExternalId(t.app, wf.accountant.cookie, wf.orgId, 'PAY-1');
    const revId = detail.currentRevision.id as string;
    const digest = detail.currentRevision.digest as string;

    const wrong = await t.app.inject({
      method: 'POST',
      url: `/api/v1/revisions/${revId}/approve`,
      headers: authHeaders(wf.accountant.cookie, wf.orgId),
      payload: { digest: 'deadbeef' },
    });
    expect(wrong.statusCode).toBe(409);
    expect(wrong.json().error.code).toBe('digest_mismatch');

    const ok = await t.app.inject({
      method: 'POST',
      url: `/api/v1/revisions/${revId}/approve`,
      headers: authHeaders(wf.accountant.cookie, wf.orgId),
      payload: { digest },
    });
    expect(ok.statusCode).toBe(200);

    // Second approval of the same revision is rejected.
    const again = await t.app.inject({
      method: 'POST',
      url: `/api/v1/revisions/${revId}/approve`,
      headers: authHeaders(wf.accountant.cookie, wf.orgId),
      payload: { digest },
    });
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe('already_approved');
  });

  it('editing invalidates a prior revision (stale) and segregation-of-duties blocks self-approval', async () => {
    const detail = await getPaymentByExternalId(t.app, wf.accountant.cookie, wf.orgId, 'PAY-2');
    const r1Id = detail.currentRevision.id as string;
    const r1Digest = detail.currentRevision.digest as string;
    const invoiceId = detail.currentRevision.lines[0].invoiceId as string;

    // Accountant edits the allocation, creating r2.
    const edit = await t.app.inject({
      method: 'PUT',
      url: `/api/v1/payments/${detail.payment.id}/allocation`,
      headers: authHeaders(wf.accountant.cookie, wf.orgId),
      payload: { lines: [{ invoiceId, amount: '300.00' }], expectedRevisionNumber: detail.currentRevision.revisionNumber },
    });
    expect(edit.statusCode).toBe(200);
    const r2Id = edit.json().revisionId as string;
    const r2Digest = edit.json().digest as string;

    // Approving the now-superseded r1 is rejected as stale.
    const stale = await t.app.inject({
      method: 'POST',
      url: `/api/v1/revisions/${r1Id}/approve`,
      headers: authHeaders(wf.accountant2.cookie, wf.orgId),
      payload: { digest: r1Digest },
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error.code).toBe('stale_revision');

    // The accountant who edited r2 cannot approve it (SoD).
    const selfApprove = await t.app.inject({
      method: 'POST',
      url: `/api/v1/revisions/${r2Id}/approve`,
      headers: authHeaders(wf.accountant.cookie, wf.orgId),
      payload: { digest: r2Digest },
    });
    expect(selfApprove.statusCode).toBe(403);

    // A different accountant can.
    const otherApprove = await t.app.inject({
      method: 'POST',
      url: `/api/v1/revisions/${r2Id}/approve`,
      headers: authHeaders(wf.accountant2.cookie, wf.orgId),
      payload: { digest: r2Digest },
    });
    expect(otherApprove.statusCode).toBe(200);
  });

  it('rejects an allocation that violates the finance invariants', async () => {
    const detail = await getPaymentByExternalId(t.app, wf.accountant.cookie, wf.orgId, 'PAY-2');
    const invoiceId = detail.currentRevision.lines[0].invoiceId as string;
    // Try to allocate more than both the payment and the invoice outstanding.
    const bad = await t.app.inject({
      method: 'PUT',
      url: `/api/v1/payments/${detail.payment.id}/allocation`,
      headers: authHeaders(wf.accountant.cookie, wf.orgId),
      payload: { lines: [{ invoiceId, amount: '9999.00' }] },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.code).toBe('invalid_allocation');
  });
});
