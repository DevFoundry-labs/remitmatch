import type { FastifyInstance } from 'fastify';

/**
 * OpenAPI description of the HTTP surface. It is authored alongside the routes and kept in
 * sync by a schema-drift check in CI that asserts every registered route path appears here.
 */
export const openapiDocument = {
  openapi: '3.0.3',
  info: {
    title: 'RemitMatch API',
    version: '3.0.0',
    description:
      'Cash-application workflow API. All organization-scoped endpoints require an authenticated ' +
      'session cookie and an `x-org-id` header identifying the active organization.',
  },
  servers: [{ url: '/' }],
  components: {
    securitySchemes: {
      sessionCookie: { type: 'apiKey', in: 'cookie', name: 'rm_session' },
    },
    parameters: {
      OrgId: { name: 'x-org-id', in: 'header', required: true, schema: { type: 'string' } },
    },
  },
  security: [{ sessionCookie: [] }],
  paths: {
    '/health/live': { get: { summary: 'Liveness probe', security: [] } },
    '/health/ready': { get: { summary: 'Readiness probe (checks database)', security: [] } },
    '/auth/register': { post: { summary: 'Create a user account', security: [] } },
    '/auth/login': { post: { summary: 'Log in and receive a session cookie', security: [] } },
    '/auth/logout': { post: { summary: 'Log out (clears session)' } },
    '/auth/me': { get: { summary: 'Current user and memberships' } },
    '/orgs': {
      get: { summary: 'List organizations the user belongs to' },
      post: { summary: 'Create an organization (caller becomes admin)' },
    },
    '/members': {
      get: { summary: 'List organization members' },
      post: { summary: 'Add or invite a member (org:manage)' },
    },
    '/policy': {
      get: { summary: 'Active matching policy' },
      put: { summary: 'Create a new matching-policy version (org:manage)' },
    },
    '/customers': { get: { summary: 'List customers and aliases' } },
    '/invoices': { get: { summary: 'List invoices' } },
    '/payments': { get: { summary: 'List payments' } },
    '/payments/{id}': { get: { summary: 'Payment detail with allocation, evidence, exceptions' } },
    '/payments/{id}/rematch': { post: { summary: 'Re-run matching for one payment (allocation:edit)' } },
    '/payments/{id}/allocation': { put: { summary: 'Edit the allocation (allocation:edit)' } },
    '/imports/preview': { post: { summary: 'Validate an import file without writing (data:import)' } },
    '/imports': {
      get: { summary: 'List import batches' },
      post: { summary: 'Commit an import (idempotent by content digest) (data:import)' },
    },
    '/imports/{id}': { get: { summary: 'Import batch with row-level results' } },
    '/matching/run': { post: { summary: 'Run matching across pending payments (data:import)' } },
    '/revisions/{id}/approve': { post: { summary: 'Approve a revision by digest (allocation:approve)' } },
    '/exports': {
      get: { summary: 'List export batches' },
      post: { summary: 'Create an export of approved allocations (export:create)' },
    },
    '/exports/{id}/download': { get: { summary: 'Download export content (CSV/JSON)' } },
    '/exceptions': { get: { summary: 'List exceptions' } },
    '/exceptions/{id}/assign': { post: { summary: 'Assign an exception owner (exception:manage)' } },
    '/exceptions/{id}/notes': { post: { summary: 'Add a note to an exception (exception:manage)' } },
    '/exceptions/{id}/resolve': { post: { summary: 'Resolve an exception (exception:resolve)' } },
    '/audit': { get: { summary: 'Audit event timeline' } },
    '/audit/verify': { get: { summary: 'Verify the tamper-evident audit chain' } },
    '/reports/summary': { get: { summary: 'Operational metrics for the organization' } },
  },
} as const;

export async function openapiRoutes(app: FastifyInstance): Promise<void> {
  app.get('/openapi.json', async () => openapiDocument);
  app.get('/docs', async (_request, reply) => {
    reply.header('content-type', 'text/html');
    return reply.send(`<!doctype html><html><head><meta charset="utf-8"><title>RemitMatch API</title>
<style>body{font:14px system-ui;margin:2rem;max-width:60rem}code{background:#f4f4f5;padding:.1rem .3rem;border-radius:4px}li{margin:.2rem 0}</style>
</head><body><h1>RemitMatch API v3.0.0</h1>
<p>Machine-readable spec: <a href="/openapi.json">/openapi.json</a></p>
<p>Organization-scoped endpoints need a session cookie and the <code>x-org-id</code> header.</p>
<ul>${Object.entries(openapiDocument.paths)
      .map(
        ([p, ops]) =>
          `<li><code>${Object.keys(ops).join(', ').toUpperCase()}</code> <code>${p}</code></li>`,
      )
      .join('')}</ul></body></html>`);
  });
}
