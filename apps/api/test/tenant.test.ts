import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authHeaders, createOrg, makeApp, registerAndLogin, type TestApp } from './helpers.js';

let t: TestApp;
beforeAll(async () => {
  t = await makeApp();
});
afterAll(async () => {
  await t.close();
});

const invoicesCsv = `external_id,reference,currency,amount,customer_name
INV-A-1,INV-A-1,USD,100.00,Acme`;

describe('tenant isolation', () => {
  it('a user cannot access an organization they do not belong to', async () => {
    const alice = await registerAndLogin(t.app);
    const bob = await registerAndLogin(t.app);
    const orgA = await createOrg(t.app, alice.cookie, 'Alice Org');
    const orgB = await createOrg(t.app, bob.cookie, 'Bob Org');

    // Bob tries to use Alice's org id.
    const cross = await t.app.inject({
      method: 'GET',
      url: '/api/v1/payments',
      headers: authHeaders(bob.cookie, orgA),
    });
    expect(cross.statusCode).toBe(403);

    // Alice cannot use Bob's org id either.
    const cross2 = await t.app.inject({
      method: 'GET',
      url: '/api/v1/invoices',
      headers: authHeaders(alice.cookie, orgB),
    });
    expect(cross2.statusCode).toBe(403);
  });

  it('objects created in one org are invisible to another org', async () => {
    const alice = await registerAndLogin(t.app);
    const bob = await registerAndLogin(t.app);
    const orgA = await createOrg(t.app, alice.cookie, 'Alice Co');
    const orgB = await createOrg(t.app, bob.cookie, 'Bob Co');

    await t.app.inject({
      method: 'POST',
      url: '/api/v1/imports',
      headers: authHeaders(alice.cookie, orgA),
      payload: { kind: 'invoices', filename: 'inv.csv', content: invoicesCsv },
    });

    const aliceInvoices = await t.app.inject({
      method: 'GET',
      url: '/api/v1/invoices',
      headers: authHeaders(alice.cookie, orgA),
    });
    expect(aliceInvoices.json().length).toBe(1);

    const bobInvoices = await t.app.inject({
      method: 'GET',
      url: '/api/v1/invoices',
      headers: authHeaders(bob.cookie, orgB),
    });
    expect(bobInvoices.json().length).toBe(0);

    // Bob cannot fetch Alice's invoice by guessing the org.
    const invId = aliceInvoices.json()[0].id as string;
    const leak = await t.app.inject({
      method: 'GET',
      url: `/api/v1/payments/${invId}`,
      headers: authHeaders(bob.cookie, orgB),
    });
    expect([403, 404]).toContain(leak.statusCode);
  });
});
