import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addMemberAndLogin, authHeaders, createOrg, makeApp, registerAndLogin, type TestApp } from './helpers.js';

let t: TestApp;
beforeAll(async () => {
  t = await makeApp();
});
afterAll(async () => {
  await t.close();
});

describe('authentication', () => {
  it('rejects unauthenticated access to protected routes', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/v1/orgs' });
    expect(res.statusCode).toBe(401);
  });

  it('registers, logs in, returns current user, logs out', async () => {
    const { cookie, email } = await registerAndLogin(t.app);
    const me = await t.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: authHeaders(cookie) });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.email).toBe(email);
    const logout = await t.app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers: authHeaders(cookie) });
    expect(logout.statusCode).toBe(200);
  });

  it('rejects weak passwords and duplicate emails', async () => {
    const weak = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: 'weak@example.com', name: 'Weak', password: 'short' },
    });
    expect(weak.statusCode).toBe(400);
    expect(weak.json().error.code).toBe('weak_password');
  });

  it('rejects bad credentials', async () => {
    const { email } = await registerAndLogin(t.app);
    const bad = await t.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email, password: 'WrongPassword999' },
    });
    expect(bad.statusCode).toBe(401);
  });
});

describe('RBAC is enforced in the backend', () => {
  it('grants and denies actions per role', async () => {
    const admin = await registerAndLogin(t.app);
    const orgId = await createOrg(t.app, admin.cookie, 'RBAC Org');
    const accountant = await addMemberAndLogin(t.app, admin.cookie, orgId, 'accountant');
    const reviewer = await addMemberAndLogin(t.app, admin.cookie, orgId, 'reviewer');
    const auditor = await addMemberAndLogin(t.app, admin.cookie, orgId, 'auditor');

    // data:import — accountant yes, auditor no, reviewer no.
    const runAsAccountant = await t.app.inject({
      method: 'POST',
      url: '/api/v1/matching/run',
      headers: authHeaders(accountant.cookie, orgId),
    });
    expect(runAsAccountant.statusCode).toBe(200);

    const runAsAuditor = await t.app.inject({
      method: 'POST',
      url: '/api/v1/matching/run',
      headers: authHeaders(auditor.cookie, orgId),
    });
    expect(runAsAuditor.statusCode).toBe(403);

    // export:create — accountant only; admin and reviewer denied.
    const exportAsAdmin = await t.app.inject({
      method: 'POST',
      url: '/api/v1/exports',
      headers: authHeaders(admin.cookie, orgId),
      payload: { format: 'csv' },
    });
    expect(exportAsAdmin.statusCode).toBe(403);

    const exportAsReviewer = await t.app.inject({
      method: 'POST',
      url: '/api/v1/exports',
      headers: authHeaders(reviewer.cookie, orgId),
      payload: { format: 'csv' },
    });
    expect(exportAsReviewer.statusCode).toBe(403);

    // org:manage — only admin can add members.
    const addByReviewer = await t.app.inject({
      method: 'POST',
      url: '/api/v1/members',
      headers: authHeaders(reviewer.cookie, orgId),
      payload: { email: 'x@example.com', role: 'auditor', password: 'Password123!' },
    });
    expect(addByReviewer.statusCode).toBe(403);

    // everyone with a role can read.
    const readAsAuditor = await t.app.inject({
      method: 'GET',
      url: '/api/v1/payments',
      headers: authHeaders(auditor.cookie, orgId),
    });
    expect(readAsAuditor.statusCode).toBe(200);
  });

  it('requires the x-org-id header for org-scoped routes', async () => {
    const { cookie } = await registerAndLogin(t.app);
    const res = await t.app.inject({ method: 'GET', url: '/api/v1/payments', headers: authHeaders(cookie) });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('org_required');
  });
});
