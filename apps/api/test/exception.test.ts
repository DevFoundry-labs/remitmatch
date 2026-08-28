import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authHeaders, makeApp, type TestApp } from './helpers.js';
import { seedWorkflow, type Workflow } from './fixtures.js';

let t: TestApp;
let wf: Workflow;

beforeAll(async () => {
  t = await makeApp();
  wf = await seedWorkflow(t.app, 'Exception Org');
});
afterAll(async () => {
  await t.close();
});

describe('exceptions are first-class, owned, and recoverable', () => {
  it('lists, assigns, annotates, and resolves an exception', async () => {
    const list = await t.app.inject({ method: 'GET', url: '/api/v1/exceptions', headers: authHeaders(wf.accountant.cookie, wf.orgId) });
    expect(list.statusCode).toBe(200);
    const unknownPayer = list.json().find((e: { code: string }) => e.code === 'unknown_payer');
    expect(unknownPayer).toBeTruthy();

    const assign = await t.app.inject({
      method: 'POST',
      url: `/api/v1/exceptions/${unknownPayer.id}/assign`,
      headers: authHeaders(wf.accountant.cookie, wf.orgId),
      payload: { ownerId: wf.accountant.userId },
    });
    expect(assign.statusCode).toBe(200);
    expect(assign.json().status).toBe('in_progress');

    const note = await t.app.inject({
      method: 'POST',
      url: `/api/v1/exceptions/${unknownPayer.id}/notes`,
      headers: authHeaders(wf.accountant.cookie, wf.orgId),
      payload: { body: 'Contacted customer for remittance detail.' },
    });
    expect(note.statusCode).toBe(200);

    // Reviewer cannot resolve (needs exception:resolve).
    const reviewerResolve = await t.app.inject({
      method: 'POST',
      url: `/api/v1/exceptions/${unknownPayer.id}/resolve`,
      headers: authHeaders(wf.reviewer.cookie, wf.orgId),
      payload: { status: 'resolved' },
    });
    expect(reviewerResolve.statusCode).toBe(403);

    const resolve = await t.app.inject({
      method: 'POST',
      url: `/api/v1/exceptions/${unknownPayer.id}/resolve`,
      headers: authHeaders(wf.accountant.cookie, wf.orgId),
      payload: { status: 'resolved', note: 'Payer identified and remitted.' },
    });
    expect(resolve.statusCode).toBe(200);
    expect(resolve.json().status).toBe('resolved');
  });
});

describe('audit trail', () => {
  it('records events and the tamper-evident chain verifies', async () => {
    const events = await t.app.inject({ method: 'GET', url: '/api/v1/audit', headers: authHeaders(wf.accountant.cookie, wf.orgId) });
    expect(events.statusCode).toBe(200);
    const actions = events.json().map((e: { action: string }) => e.action);
    expect(actions).toContain('org.created');
    expect(actions).toContain('import.committed');
    expect(actions).toContain('payment.matched');

    const verify = await t.app.inject({ method: 'GET', url: '/api/v1/audit/verify', headers: authHeaders(wf.accountant.cookie, wf.orgId) });
    expect(verify.json().intact).toBe(true);
  });
});
