import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const apiRoot = join(here, '..');
const dbFile = join(apiRoot, 'prisma', 'test.db');
const require = createRequire(import.meta.url);

/** Resolve the Prisma CLI entry point so we can run it via `node` without relying on npx/PATH. */
function prismaCliPath(): string {
  const pkgPath = require.resolve('prisma/package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { bin?: Record<string, string> | string };
  const rel = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.prisma;
  if (!rel) throw new Error('Could not locate the Prisma CLI bin');
  return join(dirname(pkgPath), rel);
}

function removeDb(): void {
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    const f = dbFile + suffix;
    if (existsSync(f)) {
      try {
        rmSync(f);
      } catch {
        // best effort — a lingering handle will be replaced on the next migrate
      }
    }
  }
}

/**
 * Create a fresh migrated SQLite database before the test run.
 *
 * We invoke the Prisma CLI directly with `node <cli>` rather than `npx prisma`: under
 * `npm run ... -w <workspace>` the child process cannot reliably resolve the `prisma` binary
 * on PATH, which previously made the chained `verify` script fail. A short retry loop absorbs
 * transient Windows file locks on the query-engine binary.
 */
export async function setup(): Promise<void> {
  removeDb();
  const cli = prismaCliPath();
  const env = { ...process.env, DATABASE_URL: `file:${dbFile.replace(/\\/g, '/')}` };
  const attempts = 5;
  for (let i = 1; i <= attempts; i += 1) {
    try {
      execFileSync(process.execPath, [cli, 'migrate', 'deploy'], { cwd: apiRoot, stdio: 'pipe', env });
      return;
    } catch (err) {
      if (i === attempts) {
        const e = err as { stderr?: Buffer; stdout?: Buffer };
        const detail = (e.stderr?.toString() || e.stdout?.toString() || String(err)).trim();
        throw new Error(`prisma migrate deploy failed after ${attempts} attempts:\n${detail}`);
      }
      await new Promise((r) => setTimeout(r, 800));
    }
  }
}

export async function teardown(): Promise<void> {
  removeDb();
}
