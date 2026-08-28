// Verifies the synthetic dataset meets the benchmark composition requirements.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, 'data');

function rowCount(name) {
  const text = readFileSync(join(dataDir, name), 'utf8').trim();
  return text.split('\n').length - 1; // minus header
}

const invoices = rowCount('invoices.csv');
const gt = JSON.parse(readFileSync(join(dataDir, 'ground-truth.json'), 'utf8'));
const kinds = new Set(Object.values(gt.payments).map((p) => p.kind));
const payments = Object.keys(gt.payments).length;

const required = ['one_to_one', 'one_to_many', 'partial', 'fee_deduction', 'overpayment', 'unique_amount', 'exception'];
const missingKinds = required.filter((k) => !kinds.has(k));

const problems = [];
if (invoices < 100) problems.push(`need >=100 invoices, have ${invoices}`);
if (payments < 75) problems.push(`need >=75 payments, have ${payments}`);
if (missingKinds.length) problems.push(`missing case kinds: ${missingKinds.join(', ')}`);

if (problems.length) {
  console.error('Dataset verification FAILED:');
  for (const p of problems) console.error('  - ' + p);
  process.exit(1);
}
console.log(`Dataset OK: ${invoices} invoices, ${payments} labeled payments, kinds: ${[...kinds].join(', ')}`);
