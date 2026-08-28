import { PrismaClient } from '@prisma/client';

/**
 * Prisma client. A single instance is reused across the process. Tests inject their own
 * client bound to an isolated database via `createPrisma`.
 */
export function createPrisma(datasourceUrl?: string): PrismaClient {
  return new PrismaClient(
    datasourceUrl ? { datasources: { db: { url: datasourceUrl } } } : undefined,
  );
}

let singleton: PrismaClient | null = null;

export function getPrisma(): PrismaClient {
  if (!singleton) singleton = createPrisma();
  return singleton;
}

export type { PrismaClient };
