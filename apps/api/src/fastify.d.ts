import 'fastify';
import type { PrismaClient } from '@prisma/client';
import type { AuthUser } from './auth/context.js';
import type { Role } from './auth/rbac.js';
import type { JobRunner } from './services/jobs.js';

declare module 'fastify' {
  interface FastifyInstance {
    prisma: PrismaClient;
    jobs: JobRunner;
  }
  interface FastifyRequest {
    authUser?: AuthUser;
    orgCtx?: { orgId: string; role: Role };
  }
}
