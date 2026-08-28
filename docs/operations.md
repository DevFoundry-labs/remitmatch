# Operations

## Health

- `GET /api/v1/health/live` — liveness (process up).
- `GET /api/v1/health/ready` — readiness (checks the database); returns 503 if the DB is
  unreachable.

## Configuration

Validated on startup (see [`apps/api/src/config.ts`](../apps/api/src/config.ts)):

| Variable | Required | Notes |
| --- | --- | --- |
| `DATABASE_URL` | yes | `file:./prisma/dev.db` locally; a PostgreSQL URL in production. |
| `SESSION_SECRET` | yes | ≥ 32 chars; process refuses to start otherwise. |
| `PORT` / `HOST` | no | Defaults `4000` / `0.0.0.0`. |
| `NODE_ENV` | no | `development` \| `test` \| `production`. |
| `CORS_ORIGIN` | no | Comma-separated allowed web origins. |
| `COOKIE_SECURE` | no | `true` in production (behind TLS). |

## Background jobs

Matching runs through a durable `Job` table with bounded exponential backoff and a dead-letter
(`dead`) status after `maxAttempts`. In production the poller runs (`jobs.start`); in local/dev
and tests jobs are drained synchronously. Inspect job state via `/api/v1/reports/summary`
(`jobsByStatus`) or directly in the database.

## Admin CLI

```bash
npm run cli -w @remitmatch/api -- config:check      # validate configuration
npm run cli -w @remitmatch/api -- db:check          # verify DB connectivity
npm run cli -w @remitmatch/api -- create-user --email a@b.com --name A --password '...'
npm run cli -w @remitmatch/api -- audit:verify --org <orgId>
```

## Logging & observability

Structured logs (pino) with a per-request id. Errors return a safe message plus the request id
for correlation. Sensitive financial values are not logged.

## Resource limits

- Request body limit: 15 MB.
- Rate limit: 600 requests/minute/instance (tune per deployment).
- Subset-sum bounded by item/node/solution caps (see [matching-engine.md](matching-engine.md)).

## Graceful shutdown

The server handles `SIGTERM`/`SIGINT`: it stops the job poller, closes Fastify, and disconnects
Prisma before exiting.

See [deployment.md](deployment.md) and [backup-restore.md](backup-restore.md).
