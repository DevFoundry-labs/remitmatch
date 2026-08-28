/**
 * Deterministic benchmark runner. Loads the synthetic dataset, runs the real matching engine
 * on every payment, and scores the result against labeled ground truth. Reports high-
 * confidence precision, coverage/recall, exception rate, and invariant violations. Exits
 * non-zero if the release gates are not met (precision >= 0.90 and zero invariant violations).
 *
 * Run: npm run benchmark   (from the repo root)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  matchPayment,
  Money,
  normalizeAlias,
  normalizeInvoiceRef,
  parseCsv,
  validateAllocation,
  type CustomerRecord,
  type InvoiceRecord,
  type PaymentRecord,
  type RemittanceLine,
} from '@remitmatch/core';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, 'data');

function loadCsv(name: string) {
  return parseCsv(readFileSync(join(dataDir, name), 'utf8')).rows;
}

const customerRows = loadCsv('customers.csv');
const invoiceRows = loadCsv('invoices.csv');
const paymentRows = loadCsv('payments.csv');
const remittanceRows = loadCsv('remittance.csv');
const groundTruth = JSON.parse(readFileSync(join(dataDir, 'ground-truth.json'), 'utf8')) as {
  payments: Record<string, { kind: string; invoiceRefs?: string[]; exceptionCode?: string }>;
};

const customers: CustomerRecord[] = customerRows.map((c) => ({
  id: c.name!,
  name: c.name!,
  normalizedAliases: [normalizeAlias(c.name!), ...(c.aliases ?? '').split(';').map(normalizeAlias)].filter(Boolean),
}));

const invoices: InvoiceRecord[] = invoiceRows.map((r) => ({
  id: r.external_id!,
  customerId: r.customer_name ?? null,
  reference: r.reference!,
  normalizedRef: normalizeInvoiceRef(r.reference!),
  currency: r.currency!,
  amount: Money.parse(r.amount!, r.currency!),
  outstanding: Money.parse(r.outstanding || r.amount!, r.currency!),
  dueDate: r.due_date ?? null,
}));
const invoiceById = new Map(invoices.map((i) => [i.id, i]));

const remittanceByPayment = new Map<string, RemittanceLine[]>();
for (const r of remittanceRows) {
  const list = remittanceByPayment.get(r.payment_external_id!) ?? [];
  list.push({
    reference: r.reference || null,
    amount: r.amount ? Money.parse(r.amount, 'USD') : null,
  });
  remittanceByPayment.set(r.payment_external_id!, list);
}

// Deduplicate payment rows by external id (duplicate source rows must not double-count).
const seenPayments = new Set<string>();
const payments: PaymentRecord[] = [];
for (const p of paymentRows) {
  if (seenPayments.has(p.external_id!)) continue;
  seenPayments.add(p.external_id!);
  payments.push({
    id: p.external_id!,
    payerName: p.payer_name!,
    currency: p.currency!,
    amount: Money.parse(p.amount!, p.currency!),
    valueDate: p.value_date ?? null,
    bankReference: p.bank_reference ?? null,
    remittanceLines: remittanceByPayment.get(p.external_id!),
  });
}

let highCount = 0;
let highCorrect = 0;
let definiteCount = 0;
let recallCorrect = 0;
let exceptionGt = 0;
let exceptionDetected = 0;
let reviewCount = 0;
let exceptionOutcome = 0;
let invariantViolations = 0;
const failures: string[] = [];

const started = performance.now();
for (const payment of payments) {
  const gt = groundTruth.payments[payment.id];
  if (!gt) continue;
  const result = matchPayment({ payment, invoices, customers });

  const best = result.best;
  const engineRefs = best ? best.lines.map((l) => l.invoiceId).sort() : [];
  const gtRefs = (gt.invoiceRefs ?? []).slice().sort();
  const setsEqual = engineRefs.length === gtRefs.length && engineRefs.every((r, i) => r === gtRefs[i]);

  // Invariant check on any produced allocation.
  if (best) {
    const violations = validateAllocation(payment, best.lines, invoiceById, best.residual);
    if (violations.length > 0) {
      invariantViolations += violations.length;
      failures.push(`${payment.id}: invariant ${violations.map((v) => v.code).join(',')}`);
    }
  }

  const isExceptionOutcome = !best || best.confidence === 'exception';
  if (isExceptionOutcome) exceptionOutcome += 1;
  else if (best.confidence === 'review') reviewCount += 1;

  if (best && best.confidence === 'high') {
    highCount += 1;
    if (setsEqual && gt.kind !== 'exception') highCorrect += 1;
    else failures.push(`${payment.id}: false-high (gt=${gt.kind} refs=${gtRefs.join('+')} got=${engineRefs.join('+')})`);
  }

  if (gt.kind === 'exception') {
    exceptionGt += 1;
    if (isExceptionOutcome || (best && best.confidence !== 'high')) exceptionDetected += 1;
    else failures.push(`${payment.id}: expected exception (${gt.exceptionCode}) but got high`);
  } else if (gt.invoiceRefs) {
    definiteCount += 1;
    if (setsEqual) recallCorrect += 1;
  }
}
const elapsedMs = performance.now() - started;

const precision = highCount === 0 ? 0 : highCorrect / highCount;
const recall = definiteCount === 0 ? 0 : recallCorrect / definiteCount;
const exceptionDetection = exceptionGt === 0 ? 1 : exceptionDetected / exceptionGt;
const total = payments.filter((p) => groundTruth.payments[p.id]).length;

const report = {
  dataset: { customers: customers.length, invoices: invoices.length, payments: total },
  highConfidence: { count: highCount, correct: highCorrect, precision: round(precision) },
  coverage: { definiteAllocations: definiteCount, correct: recallCorrect, recall: round(recall) },
  exceptions: { labeled: exceptionGt, detected: exceptionDetected, detectionRate: round(exceptionDetection) },
  outcomeMix: {
    high: highCount,
    review: reviewCount,
    exception: exceptionOutcome,
    manualHandlingRate: round((reviewCount + exceptionOutcome) / total),
  },
  invariantViolations,
  runtimeMs: Math.round(elapsedMs),
  environment: { node: process.version, platform: process.platform },
  failures,
  generatedAt: new Date().toISOString(),
};

writeFileSync(join(here, 'results.json'), JSON.stringify(report, null, 2) + '\n');

console.log('\n=== RemitMatch synthetic benchmark ===');
console.log(`Dataset: ${report.dataset.invoices} invoices, ${report.dataset.payments} payments`);
console.log(`High-confidence precision: ${pct(precision)} (${highCorrect}/${highCount})`);
console.log(`Coverage/recall:           ${pct(recall)} (${recallCorrect}/${definiteCount})`);
console.log(`Exception detection:       ${pct(exceptionDetection)} (${exceptionDetected}/${exceptionGt})`);
console.log(`Manual-handling rate:      ${pct(report.outcomeMix.manualHandlingRate)}`);
console.log(`Invariant violations:      ${invariantViolations}`);
console.log(`Runtime:                   ${report.runtimeMs} ms on ${process.version} (${process.platform})`);
if (failures.length) {
  console.log('\nFailures:');
  for (const f of failures) console.log(`  - ${f}`);
}

const PRECISION_GATE = 0.9;
const gatePass = precision >= PRECISION_GATE && invariantViolations === 0;
console.log(`\nRelease gate (precision >= ${PRECISION_GATE}, 0 invariant violations): ${gatePass ? 'PASS' : 'FAIL'}`);
process.exit(gatePass ? 0 : 1);

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}
function pct(n: number): string {
  return `${(n * 100).toFixed(1)}%`;
}
