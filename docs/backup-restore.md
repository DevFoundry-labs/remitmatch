# Backup & restore

## What to back up

1. **The database** — all workflow state, allocations, approvals, exceptions, and the audit
   chain.
2. **Uploaded source objects** — if you enable object storage for original files (the default
   local adapter stores nothing beyond the database).
3. **Configuration** — your `.env` / secret manager entries (store secrets in a secret manager,
   never in the repo).

## SQLite (development / small deployments)

The database is a single file (`apps/api/prisma/dev.db`). Back it up with a consistent copy:

```bash
# with the app stopped, or using SQLite's backup API
cp apps/api/prisma/dev.db backups/dev-$(date +%F).db
```

Restore by stopping the app and replacing the file.

## PostgreSQL (production)

```bash
pg_dump "$DATABASE_URL" > backups/remitmatch-$(date +%F).sql   # backup
psql "$DATABASE_URL" < backups/remitmatch-YYYY-MM-DD.sql        # restore (into an empty DB)
```

Automate with your platform's managed backups and test restores regularly.

## Migrations & destructive changes

- Apply migrations with `npx prisma migrate deploy` (never `migrate reset` in production).
- Always back up before upgrading.
- Migrations are additive by design; a change that would drop or rewrite data must be reviewed,
  documented in the changelog, and accompanied by a backup step.

## Audit integrity after restore

After a restore, verify the audit chain per organization:

```bash
npm run cli -w @remitmatch/api -- audit:verify --org <orgId>
```

## Recovery objectives

State honest RPO/RTO for your deployment based on your backup cadence and restore drills.
RemitMatch does not impose specific objectives; the single-file (SQLite) and `pg_dump`
(PostgreSQL) paths above support point-in-time-ish recovery to your last backup.
