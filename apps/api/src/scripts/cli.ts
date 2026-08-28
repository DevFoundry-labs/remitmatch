/**
 * Administrative CLI: `npm run cli -w @remitmatch/api -- <command>`.
 *   config:check          Validate environment configuration.
 *   db:check              Verify database connectivity.
 *   create-user           Create a user: --email --name --password
 *   audit:verify --org    Verify an organization's audit chain.
 */
import { getConfig } from '../config.js';
import { getPrisma } from '../db.js';
import { hashPassword, isAcceptablePassword } from '../auth/passwords.js';
import { verifyAuditChain } from '../lib/audit.js';

function arg(name: string): string | undefined {
  const idx = process.argv.indexOf(`--${name}`);
  return idx >= 0 ? process.argv[idx + 1] : undefined;
}

async function main(): Promise<void> {
  const command = process.argv[2];
  switch (command) {
    case 'config:check': {
      const cfg = getConfig();
      console.log(`OK: NODE_ENV=${cfg.NODE_ENV}, PORT=${cfg.PORT}, DB configured, session secret present.`);
      return;
    }
    case 'db:check': {
      const prisma = getPrisma();
      await prisma.$queryRawUnsafe('SELECT 1');
      console.log('OK: database reachable.');
      await prisma.$disconnect();
      return;
    }
    case 'create-user': {
      const email = arg('email');
      const name = arg('name') ?? email;
      const password = arg('password');
      if (!email || !password) throw new Error('create-user requires --email and --password');
      if (!isAcceptablePassword(password)) throw new Error('Password must be at least 10 characters');
      const prisma = getPrisma();
      const user = await prisma.user.create({
        data: { email, name: name!, passwordHash: await hashPassword(password) },
      });
      console.log(`Created user ${user.email} (${user.id}).`);
      await prisma.$disconnect();
      return;
    }
    case 'audit:verify': {
      const orgId = arg('org');
      if (!orgId) throw new Error('audit:verify requires --org <orgId>');
      const prisma = getPrisma();
      const broken = await verifyAuditChain(prisma, orgId);
      console.log(broken === null ? 'OK: audit chain intact.' : `BROKEN at seq ${broken}`);
      await prisma.$disconnect();
      if (broken !== null) process.exit(2);
      return;
    }
    default:
      console.log('Unknown command. See src/scripts/cli.ts for usage.');
      process.exit(1);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
