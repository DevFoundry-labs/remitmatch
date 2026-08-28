import type { FastifyInstance } from 'fastify';
import { auditRoutes } from './audit.js';
import { authRoutes } from './auth.js';
import { dataRoutes } from './data.js';
import { exceptionRoutes } from './exceptions.js';
import { healthRoutes } from './health.js';
import { importRoutes } from './imports.js';
import { openapiRoutes } from './openapi.js';
import { orgRoutes } from './orgs.js';
import { workflowRoutes } from './workflow.js';

export async function registerRoutes(app: FastifyInstance): Promise<void> {
  const api = async (scoped: FastifyInstance) => {
    await healthRoutes(scoped);
    await openapiRoutes(scoped);
    await authRoutes(scoped);
    await orgRoutes(scoped);
    await dataRoutes(scoped);
    await importRoutes(scoped);
    await workflowRoutes(scoped);
    await exceptionRoutes(scoped);
    await auditRoutes(scoped);
  };
  await app.register(api, { prefix: '/api/v1' });
}
