import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authHeaders, makeApp, type TestApp } from './helpers.js';
import { getPaymentByExternalId, seedWorkflow, type Workflow } from './fixtures.js';

let t: TestApp;
let wf: Workflow;

beforeAll(async () => {
  t = await makeApp();
  wf = await seedWorkflow(t.app, 'Export Org');
  // Approve PAY-1 so there is something to export.
  const detail = await getPaymentByExternalId(t.app, wf.accountant.cookie, wf.orgId, 'PAY-1');
  await t.app.inject({
    method: 'POST',
    url: `/api/v1/revisions/${detail.currentRevision.id}/approve`,
    headers: authHeaders(wf.accountant.cookie, wf.orgId),
    payload: { digest: detail.currentRevision.digest },
  });
});
afterAll(async () => {
  await t.close();
});

describe('export of approved allocations', () => {
  it('exports only approved allocations and is idempotent by key', async () => {
    const first = await t.app.inject({
      method: 'POST',
      url: '/api/v1/exports',
      headers: authHeaders(wf.accountant.cookie, wf.orgId),
      payload: { format: 'csv', idempotencyKey: 'run-1' },
    });
    expect(first.statusCode).toBe(200);
    expect(first.json().itemCount).toBeGreaterThanOrEqual(1);
    expect(first.json().idempotentReplay).toBe(false);
    const batchId = first.json().batchId as string;

    // Same key -> same batch, no duplicate export.
    const retry = await t.app.inject({
      method: 'POST',
      url: '/api/v1/exports',
      headers: authHeaders(wf.accountant.cookie, wf.orgId),
      payload: { format: 'csv', idempotencyKey: 'run-1' },
    });
    expect(retry.json().idempotentReplay).toBe(true);
    expect(retry.json().batchId).toBe(batchId);
  });

  it('download is deterministic and digest-verified', async () => {
    const list = await t.app.inject({ method: 'GET', url: '/api/v1/exports', headers: authHeaders(wf.accountant.cookie, wf.orgId) });
    const batchId = list.json()[0].id as string;

    const d1 = await t.app.inject({ method: 'GET', url: `/api/v1/exports/${batchId}/download`, headers: authHeaders(wf.accountant.cookie, wf.orgId) });
    const d2 = await t.app.inject({ method: 'GET', url: `/api/v1/exports/${batchId}/download`, headers: authHeaders(wf.accountant.cookie, wf.orgId) });
    expect(d1.body).toBe(d2.body); // deterministic
    expect(d1.headers['x-digest-verified']).toBe('true');
    expect(d1.body).toContain('INV-1001');
    expect(d1.body).toContain('PAY-1');
  });

  it('refuses to export when there is nothing newly approved', async () => {
    // A fresh org with no approvals.
    const wf2 = await seedWorkflow(t.app, 'Empty Export Org');
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/v1/exports',
      headers: authHeaders(wf2.accountant.cookie, wf2.orgId),
      payload: { format: 'json' },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('nothing_to_export');
  });
});
