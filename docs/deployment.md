# Deployment

> The development server is not a production server. This guide describes a production-shaped
> deployment. Container images are built and scanned in CI; see the note at the end about what
> has and has not been verified on the maintainer's build host.

## Topology

```
[browser] --HTTPS--> [reverse proxy / TLS] --> [web static assets]
                                            --> [api (Fastify)] --> [PostgreSQL]
                                                                 --> [object storage (optional)]
```

## Production database (PostgreSQL)

The local/CI database is SQLite. For production, use PostgreSQL:

1. Set the Prisma datasource `provider` to `postgresql` in
   [`apps/api/prisma/schema.prisma`](../apps/api/prisma/schema.prisma).
2. Point `DATABASE_URL` at your cluster.
3. Run `npx prisma migrate deploy` from `apps/api`.

The schema avoids SQLite-only features, so this is a datasource change rather than a rewrite.

## Environment

Set at minimum `DATABASE_URL`, a strong `SESSION_SECRET` (≥ 32 chars), `NODE_ENV=production`,
`COOKIE_SECURE=true`, and `CORS_ORIGIN` = your web origin. See [operations.md](operations.md).

## Containers

A multi-stage `Dockerfile` builds the API as a non-root image with a health check. A
`docker-compose.yml` wires the API and web for local production-like evaluation.

```bash
docker compose up --build
```

## Reverse proxy & TLS

Terminate TLS at a reverse proxy (nginx, Caddy, a cloud LB). Forward `/api` to the API service
and serve the built web assets (`apps/web/dist`) as static files. Set `trustProxy` behavior via
`NODE_ENV=production` (already handled in `app.ts`).

## Upgrades

Between `v3.x` releases: pull the new version, `npm ci`, `npx prisma migrate deploy`, rebuild,
and restart. Review [CHANGELOG.md](../CHANGELOG.md) for any migration notes. Always back up
first — see [backup-restore.md](backup-restore.md).

## Verification status (honest note)

The maintainer build host for `v3.0.0` did not have Docker or a local PostgreSQL available. The
full application, all 102 automated tests, and the benchmark were verified locally against
SQLite. The container image build is exercised in **CI** (`docker build`). The **PostgreSQL path
is not yet covered by automated tests** — it is documented and portable by design; validate it
in your own environment before production use. We do not claim PostgreSQL or container runtime
verification we did not perform.
