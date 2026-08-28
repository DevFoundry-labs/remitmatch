// One-shot local setup: ensure apps/api/.env exists, generate the Prisma client, apply
// migrations to the local SQLite database. Cross-platform, safe to re-run.
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const apiRoot = join(root, 'apps', 'api');
const envPath = join(apiRoot, '.env');
const examplePath = join(apiRoot, '.env.example');

if (!existsSync(envPath)) {
  copyFileSync(examplePath, envPath);
  // Replace the placeholder secret with a fresh random one.
  const secret = randomBytes(32).toString('hex');
  const contents = readFileSync(envPath, 'utf8').replace(/SESSION_SECRET=.*/, `SESSION_SECRET="${secret}"`);
  writeFileSync(envPath, contents);
  console.log('Created apps/api/.env with a generated SESSION_SECRET.');
} else {
  console.log('apps/api/.env already exists — leaving it untouched.');
}

const env = { ...process.env, DATABASE_URL: process.env.DATABASE_URL ?? 'file:./prisma/dev.db' };
console.log('Generating Prisma client…');
execSync('npx prisma generate', { cwd: apiRoot, stdio: 'inherit', env });
console.log('Applying database migrations…');
execSync('npx prisma migrate deploy', { cwd: apiRoot, stdio: 'inherit', env });
console.log('\nSetup complete. Next: npm run seed  (optional sample data) then npm run dev:api / npm run dev:web');
