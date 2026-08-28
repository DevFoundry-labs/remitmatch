import { buildApp } from './app.js';
import { getConfig } from './config.js';
import { getPrisma } from './db.js';

async function main(): Promise<void> {
  const cfg = getConfig();
  const prisma = getPrisma();
  const app = await buildApp({ prisma });

  // Start the background job poller (matching/exports run out-of-band in production).
  app.jobs.start(1000);

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, 'shutting down');
    app.jobs.stop();
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ port: cfg.PORT, host: cfg.HOST });
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
