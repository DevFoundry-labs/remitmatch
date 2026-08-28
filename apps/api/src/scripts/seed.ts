/**
 * Development seed. Creates a sample organization with one user per role so the app can be
 * explored immediately. This is a DEV convenience — it prints a loud warning and uses a
 * password from SEED_PASSWORD (or a clearly non-production default). Production startup never
 * seeds and never ships a default password.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPrisma } from '../db.js';
import { hashPassword } from '../auth/passwords.js';
import { addMember, createOrganization } from '../services/orgs.js';
import { commitImport, type ImportKind } from '../services/imports.js';
import { enqueueMatchingForOrg } from '../services/matching.js';
import { JobRunner } from '../services/jobs.js';
import { runMatchForPayment } from '../services/matching.js';

const here = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(here, '..', '..', '..', '..', 'benchmark', 'data');

async function loadSample(prisma: ReturnType<typeof getPrisma>, orgId: string, actorId: string) {
  const files: Array<{ kind: ImportKind; file: string }> = [
    { kind: 'customers', file: 'customers.csv' },
    { kind: 'invoices', file: 'invoices.csv' },
    { kind: 'payments', file: 'payments.csv' },
    { kind: 'remittance', file: 'remittance.csv' },
  ];
  for (const { kind, file } of files) {
    try {
      const content = readFileSync(join(DATA_DIR, file), 'utf8');
      const summary = await commitImport(prisma, { orgId, actorId, kind, filename: file, content });
      console.log(`  imported ${kind}: ${summary.accepted} accepted, ${summary.rejected} rejected`);
    } catch (err) {
      console.log(`  (skipped ${kind}: ${(err as Error).message})`);
    }
  }
}

async function main(): Promise<void> {
  const prisma = getPrisma();
  const password = process.env.SEED_PASSWORD ?? 'ChangeMe123!';
  console.warn('\n[seed] DEV ONLY. Do not use these credentials in production.\n');

  const roles = [
    { email: 'admin@example.com', name: 'Ada Admin', role: 'admin' as const },
    { email: 'accountant@example.com', name: 'Cass Accountant', role: 'accountant' as const },
    { email: 'reviewer@example.com', name: 'Rey Reviewer', role: 'reviewer' as const },
    { email: 'auditor@example.com', name: 'Al Auditor', role: 'auditor' as const },
  ];

  const admin = await prisma.user.upsert({
    where: { email: roles[0]!.email },
    update: {},
    create: { email: roles[0]!.email, name: roles[0]!.name, passwordHash: await hashPassword(password) },
  });

  const existingOrg = await prisma.organization.findFirst({ where: { name: 'Sample Org' } });
  const org = existingOrg ?? (await createOrganization(prisma, { name: 'Sample Org', ownerUserId: admin.id }));

  for (const r of roles.slice(1)) {
    try {
      await addMember(prisma, { orgId: org.id, actorId: admin.id, email: r.email, name: r.name, password, role: r.role });
    } catch {
      // already a member
    }
  }

  console.log(`Organization: ${org.name} (${org.id})`);
  console.log('Users (password from SEED_PASSWORD or default "ChangeMe123!"):');
  for (const r of roles) console.log(`  ${r.role.padEnd(11)} ${r.email}`);

  console.log('\nLoading bundled synthetic sample data...');
  await loadSample(prisma, org.id, admin.id);

  console.log('Running matching...');
  const jobs = new JobRunner(prisma, {
    match_payment: async (job, p) => {
      const { paymentId } = JSON.parse(job.payloadJson) as { paymentId: string };
      await runMatchForPayment(p, job.orgId, paymentId);
    },
  });
  const queued = await enqueueMatchingForOrg(prisma, jobs, org.id);
  await jobs.drain();
  console.log(`  matched ${queued} payments.`);

  await prisma.$disconnect();
  console.log('\nSeed complete. Start the API and log in as accountant@example.com.');
}

main().catch(async (err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
