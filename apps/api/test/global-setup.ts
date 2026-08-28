import { execSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const apiRoot = join(here, '..');
const dbFile = join(apiRoot, 'prisma', 'test.db');

/** Create a fresh migrated SQLite database before the test run; remove it afterwards. */
export async function setup(): Promise<void> {
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    const f = dbFile + suffix;
    if (existsSync(f)) rmSync(f);
  }
  execSync('npx prisma migrate deploy', {
    cwd: apiRoot,
    stdio: 'ignore',
    env: { ...process.env, DATABASE_URL: `file:${dbFile.replace(/\\/g, '/')}` },
  });
}

export async function teardown(): Promise<void> {
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    const f = dbFile + suffix;
    if (existsSync(f)) {
      try {
        rmSync(f);
      } catch {
        // best effort
      }
    }
  }
}
