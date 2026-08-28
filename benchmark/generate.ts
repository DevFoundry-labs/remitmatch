/**
 * Deterministic synthetic benchmark generator. Produces customers/invoices/payments/
 * remittance CSVs plus labeled ground truth. Fully deterministic: running it again yields
 * byte-identical files. The data is clearly synthetic and safe to publish.
 *
 * Run: node --import tsx benchmark/generate.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toCsv } from '@remitmatch/core';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, 'data');
mkdirSync(dataDir, { recursive: true });

interface GT {
  kind:
    | 'one_to_one'
    | 'one_to_many'
    | 'partial'
    | 'fee_deduction'
    | 'overpayment'
    | 'unique_amount'
    | 'exception';
  invoiceRefs?: string[];
  exceptionCode?: string;
  note?: string;
}

const customers: Array<{ name: string; aliases: string }> = [
  { name: 'Acme Industries', aliases: 'Acme Inc;Acme Industries LLC' },
  { name: 'Globex', aliases: 'Globex Corporation;Globex Co' },
  { name: 'Initech', aliases: 'Initech LLC' },
  { name: 'Umbrella', aliases: 'Umbrella Corp;Umbrella Corporation' },
  { name: 'Stark Trading', aliases: 'Stark Trading Ltd;Stark' },
  { name: 'Wayne Supplies', aliases: 'Wayne Supplies Inc;Wayne' },
  { name: 'Wonka', aliases: 'Wonka Industries;Wonka Co' },
  { name: 'Cyberdyne', aliases: 'Cyberdyne Systems' },
  { name: 'Soylent', aliases: 'Soylent Corp' },
  { name: 'Hooli', aliases: 'Hooli Inc;Hooli' },
  { name: 'Vandelay', aliases: 'Vandelay Industries' },
  { name: 'Massive Dynamic', aliases: 'Massive Dynamic LLC;Massive' },
];

const invoices: Array<Record<string, string>> = [];
const payments: Array<Record<string, string>> = [];
const remittance: Array<Record<string, string>> = [];
const groundTruth: Record<string, GT> = {};

let invSeq = 1000;
function addInvoice(customer: string, amount: string, currency = 'USD', dueDate = '2024-03-15'): string {
  invSeq += 1;
  const ref = `INV-${invSeq}`;
  invoices.push({
    external_id: ref,
    reference: ref,
    currency,
    amount,
    outstanding: amount,
    customer_name: customer,
    due_date: dueDate,
  });
  return ref;
}

let paySeq = 5000;
function addPayment(
  payer: string,
  amount: string,
  gt: GT,
  opts: { currency?: string; remit?: Array<{ ref: string; amount?: string }>; valueDate?: string } = {},
): string {
  paySeq += 1;
  const ext = `PAY-${paySeq}`;
  payments.push({
    external_id: ext,
    payer_name: payer,
    currency: opts.currency ?? 'USD',
    amount,
    value_date: opts.valueDate ?? '2024-03-20',
    bank_reference: ext,
  });
  for (const r of opts.remit ?? []) {
    remittance.push({ payment_external_id: ext, reference: r.ref, amount: r.amount ?? '' });
  }
  groundTruth[ext] = gt;
  return ext;
}

// --- Build a spread of invoices per customer -------------------------------
const amountsPool = ['120.00', '250.00', '380.00', '500.00', '640.00', '750.00', '900.00', '1250.00', '175.50', '425.25'];
const customerInvoices = new Map<string, string[]>();
for (const c of customers) {
  const refs: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    const amount = amountsPool[(invSeq + i) % amountsPool.length]!;
    refs.push(addInvoice(c.name, amount));
  }
  customerInvoices.set(c.name, refs);
}
// A few EUR invoices for the currency-mismatch scenarios.
const eurInvoice = addInvoice('Globex', '300.00', 'EUR');

// --- Scenario payments -----------------------------------------------------

// 1) One-to-one exact reference (high). ~30
for (let i = 0; i < 30; i += 1) {
  const c = customers[i % customers.length]!;
  const ref = customerInvoices.get(c.name)![i % 10]!;
  const inv = invoices.find((x) => x.reference === ref)!;
  addPayment(c.aliases.split(';')[0]!, inv.amount!, { kind: 'one_to_one', invoiceRefs: [ref] }, {
    remit: [{ ref }],
  });
}

// 2) One-to-many via remittance (high). ~15
for (let i = 0; i < 15; i += 1) {
  const c = customers[i % customers.length]!;
  const refs = customerInvoices.get(c.name)!.slice(0, 2);
  const a = invoices.find((x) => x.reference === refs[0])!;
  const b = invoices.find((x) => x.reference === refs[1])!;
  const total = (Number(a.amount) + Number(b.amount)).toFixed(2);
  addPayment(c.name, total, { kind: 'one_to_many', invoiceRefs: refs }, {
    remit: [
      { ref: refs[0]!, amount: a.amount },
      { ref: refs[1]!, amount: b.amount },
    ],
  });
}

// 3) Unique amount, no remittance -> subset/exact amount (high/review). ~8
for (let i = 0; i < 8; i += 1) {
  const c = customers[(i + 3) % customers.length]!;
  const ref = customerInvoices.get(c.name)![(i + 4) % 10]!;
  const inv = invoices.find((x) => x.reference === ref)!;
  addPayment(c.name, inv.amount!, { kind: 'unique_amount', invoiceRefs: [ref] });
}

// 4) Partial payment (review). ~8
for (let i = 0; i < 8; i += 1) {
  const c = customers[(i + 1) % customers.length]!;
  const ref = customerInvoices.get(c.name)![(i + 2) % 10]!;
  const inv = invoices.find((x) => x.reference === ref)!;
  const partial = (Number(inv.amount) - 50).toFixed(2);
  addPayment(c.name, partial, { kind: 'partial', invoiceRefs: [ref] }, { remit: [{ ref, amount: partial }] });
}

// 4b) Fee / deduction within tolerance (payment slightly under invoice). ~6
for (let i = 0; i < 6; i += 1) {
  const c = customers[(i + 6) % customers.length]!;
  const ref = customerInvoices.get(c.name)![(i + 5) % 10]!;
  const inv = invoices.find((x) => x.reference === ref)!;
  const paid = (Number(inv.amount) - 3).toFixed(2); // $3 bank fee/deduction
  addPayment(c.name, paid, { kind: 'fee_deduction', invoiceRefs: [ref] }, { remit: [{ ref, amount: paid }] });
}

// 5) Overpayment (review). ~5
for (let i = 0; i < 5; i += 1) {
  const c = customers[(i + 5) % customers.length]!;
  const ref = customerInvoices.get(c.name)![(i + 1) % 10]!;
  const inv = invoices.find((x) => x.reference === ref)!;
  const over = (Number(inv.amount) + 100).toFixed(2);
  addPayment(c.name, over, { kind: 'overpayment', invoiceRefs: [ref] }, { remit: [{ ref }] });
}

// 6) Unknown payer (exception). ~5
for (let i = 0; i < 5; i += 1) {
  addPayment(`Unknown Buyer ${i}`, '333.00', { kind: 'exception', exceptionCode: 'unknown_payer' });
}

// 7) Currency mismatch (exception). ~3
for (let i = 0; i < 3; i += 1) {
  addPayment('Globex', '300.00', { kind: 'exception', exceptionCode: 'currency_mismatch' }, { currency: 'GBP' });
}
void eurInvoice;

// 8) Ambiguous competing subsets (exception). ~2
// Create a dedicated customer with invoices 250,250,500 and pay 500.
for (let i = 0; i < 2; i += 1) {
  const c = customers[(i + 7) % customers.length]!;
  const r1 = addInvoice(c.name, '250.00');
  const r2 = addInvoice(c.name, '250.00');
  const r3 = addInvoice(c.name, '500.00');
  void r1;
  void r2;
  void r3;
  addPayment(c.name, '500.00', { kind: 'exception', exceptionCode: 'ambiguous_allocation' });
}

// 9) Duplicate payment rows (idempotency at import) — same external id repeated once.
const dupExt = payments[0]!.external_id!;
payments.push({ ...payments[0]! }); // duplicate row; import upsert must not duplicate
void dupExt;

// --- Write files -----------------------------------------------------------
writeFileSync(join(dataDir, 'customers.csv'), toCsv(['name', 'aliases'], customers));
writeFileSync(
  join(dataDir, 'invoices.csv'),
  toCsv(['external_id', 'reference', 'currency', 'amount', 'outstanding', 'customer_name', 'due_date'], invoices),
);
writeFileSync(
  join(dataDir, 'payments.csv'),
  toCsv(['external_id', 'payer_name', 'currency', 'amount', 'value_date', 'bank_reference'], payments),
);
writeFileSync(join(dataDir, 'remittance.csv'), toCsv(['payment_external_id', 'reference', 'amount'], remittance));
writeFileSync(
  join(dataDir, 'ground-truth.json'),
  JSON.stringify({ version: '1.0.0', payments: groundTruth }, null, 2) + '\n',
);

console.log(
  `Generated ${invoices.length} invoices, ${payments.length} payment rows, ${remittance.length} remittance lines, ${Object.keys(groundTruth).length} labeled payments.`,
);
