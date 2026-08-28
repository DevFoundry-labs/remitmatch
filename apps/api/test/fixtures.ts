import type { FastifyInstance } from 'fastify';
import { addMemberAndLogin, authHeaders, createOrg, registerAndLogin } from './helpers.js';

export const CUSTOMERS_CSV = `name,aliases
Acme,Acme Inc;Acme Corporation
Globex,Globex LLC`;

export const INVOICES_CSV = `external_id,reference,currency,amount,outstanding,customer_name,due_date
INV-1001,INV-1001,USD,500.00,500.00,Acme,2024-03-01
INV-1002,INV-1002,USD,250.00,250.00,Acme,2024-03-05
INV-2001,INV-2001,USD,300.00,300.00,Globex,2024-03-10`;

export const PAYMENTS_CSV = `external_id,payer_name,currency,amount,value_date,bank_reference
PAY-1,Acme Inc,USD,500.00,2024-03-02,WIRE-1
PAY-2,Globex LLC,USD,300.00,2024-03-11,WIRE-2
PAY-3,Unknown Buyer,USD,999.00,2024-03-12,WIRE-3`;

export const REMITTANCE_CSV = `payment_external_id,reference,amount
PAY-1,INV-1001,500.00`;

export interface Workflow {
  orgId: string;
  admin: { cookie: string; userId: string };
  accountant: { cookie: string; userId: string };
  accountant2: { cookie: string; userId: string };
  reviewer: { cookie: string; userId: string };
}

async function importFile(app: FastifyInstance, cookie: string, orgId: string, kind: string, content: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/imports',
    headers: authHeaders(cookie, orgId),
    payload: { kind, filename: `${kind}.csv`, content },
  });
  if (res.statusCode !== 200) throw new Error(`import ${kind} failed: ${res.body}`);
  return res.json();
}

/** Full setup: org, roles, all sample data imported, and matching run. */
export async function seedWorkflow(app: FastifyInstance, name = 'WF Org'): Promise<Workflow> {
  const admin = await registerAndLogin(app);
  const orgId = await createOrg(app, admin.cookie, name);
  const accountant = await addMemberAndLogin(app, admin.cookie, orgId, 'accountant');
  const accountant2 = await addMemberAndLogin(app, admin.cookie, orgId, 'accountant');
  const reviewer = await addMemberAndLogin(app, admin.cookie, orgId, 'reviewer');

  await importFile(app, accountant.cookie, orgId, 'customers', CUSTOMERS_CSV);
  await importFile(app, accountant.cookie, orgId, 'invoices', INVOICES_CSV);
  await importFile(app, accountant.cookie, orgId, 'payments', PAYMENTS_CSV);
  await importFile(app, accountant.cookie, orgId, 'remittance', REMITTANCE_CSV);

  const run = await app.inject({
    method: 'POST',
    url: '/api/v1/matching/run',
    headers: authHeaders(accountant.cookie, orgId),
  });
  if (run.statusCode !== 200) throw new Error(`matching run failed: ${run.body}`);

  return {
    orgId,
    admin: { cookie: admin.cookie, userId: admin.userId },
    accountant: { cookie: accountant.cookie, userId: accountant.userId },
    accountant2: { cookie: accountant2.cookie, userId: accountant2.userId },
    reviewer: { cookie: reviewer.cookie, userId: reviewer.userId },
  };
}

export async function getPaymentByExternalId(
  app: FastifyInstance,
  cookie: string,
  orgId: string,
  externalId: string,
) {
  const list = await app.inject({ method: 'GET', url: '/api/v1/payments', headers: authHeaders(cookie, orgId) });
  const payment = list.json().find((p: { externalId: string }) => p.externalId === externalId);
  if (!payment) throw new Error(`payment ${externalId} not found`);
  const detail = await app.inject({
    method: 'GET',
    url: `/api/v1/payments/${payment.id}`,
    headers: authHeaders(cookie, orgId),
  });
  return detail.json();
}
