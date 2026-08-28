import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authHeaders, createOrg, makeApp, registerAndLogin, type TestApp } from './helpers.js';
import { CUSTOMERS_CSV, INVOICES_CSV } from './fixtures.js';

let t: TestApp;
let cookie: string;
let orgId: string;

beforeAll(async () => {
  t = await makeApp();
  const admin = await registerAndLogin(t.app);
  cookie = admin.cookie;
  orgId = await createOrg(t.app, cookie, 'Import Org');
});
afterAll(async () => {
  await t.close();
});

function post(url: string, payload: unknown) {
  return t.app.inject({ method: 'POST', url, headers: authHeaders(cookie, orgId), payload });
}

describe('import preview', () => {
  it('validates without writing and reports row outcomes', async () => {
    const res = await post('/api/v1/imports/preview', {
      kind: 'invoices',
      filename: 'inv.csv',
      content: INVOICES_CSV,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().accepted).toBe(3);
    expect(res.json().rejected).toBe(0);
    // Nothing persisted by preview.
    const list = await t.app.inject({ method: 'GET', url: '/api/v1/invoices', headers: authHeaders(cookie, orgId) });
    expect(list.json().length).toBe(0);
  });

  it('rejects a file missing required columns', async () => {
    const res = await post('/api/v1/imports/preview', {
      kind: 'invoices',
      filename: 'bad.csv',
      content: 'reference,amount\nINV-9,10.00',
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('missing_columns');
  });
});

describe('import commit + partial errors', () => {
  it('accepts valid rows and reports invalid ones (safe partial acceptance)', async () => {
    const content = `external_id,reference,currency,amount,customer_name
INV-OK-1,INV-OK-1,USD,100.00,Acme
INV-BAD-1,INV-BAD-1,USD,not-a-number,Acme
INV-OK-2,INV-OK-2,USD,50.00,Acme`;
    const res = await post('/api/v1/imports', { kind: 'invoices', filename: 'mixed.csv', content });
    expect(res.statusCode).toBe(200);
    expect(res.json().accepted).toBe(2);
    expect(res.json().rejected).toBe(1);
    const badRow = res.json().rows.find((r: { ok: boolean }) => !r.ok);
    expect(badRow.rowNumber).toBe(3); // header=1, first data=2
  });
});

describe('import idempotency', () => {
  it('re-importing the identical file does not duplicate and is flagged as replay', async () => {
    await post('/api/v1/imports', { kind: 'customers', filename: 'c.csv', content: CUSTOMERS_CSV });
    const before = await t.app.inject({ method: 'GET', url: '/api/v1/customers', headers: authHeaders(cookie, orgId) });
    const countBefore = before.json().length;

    const replay = await post('/api/v1/imports', { kind: 'customers', filename: 'c.csv', content: CUSTOMERS_CSV });
    expect(replay.json().idempotentReplay).toBe(true);

    const after = await t.app.inject({ method: 'GET', url: '/api/v1/customers', headers: authHeaders(cookie, orgId) });
    expect(after.json().length).toBe(countBefore);
  });

  it('re-importing a corrected file upserts by external_id instead of duplicating', async () => {
    const v1 = `external_id,reference,currency,amount,customer_name
INV-UP-1,INV-UP-1,USD,100.00,Acme`;
    const v2 = `external_id,reference,currency,amount,customer_name
INV-UP-1,INV-UP-1,USD,175.00,Acme`;
    await post('/api/v1/imports', { kind: 'invoices', filename: 'up1.csv', content: v1 });
    await post('/api/v1/imports', { kind: 'invoices', filename: 'up2.csv', content: v2 });
    const invoices = await t.app.inject({ method: 'GET', url: '/api/v1/invoices', headers: authHeaders(cookie, orgId) });
    const matching = invoices.json().filter((i: { reference: string }) => i.reference === 'INV-UP-1');
    expect(matching.length).toBe(1);
    expect(matching[0].amountMinor).toBe('17500'); // updated, not duplicated
  });
});
