# Troubleshooting

## `npm run setup` fails generating the Prisma client

Ensure Node.js 20+ and that `npm install` completed. On restricted npm setups, install scripts
for `@prisma/client`/`prisma` and `esbuild` may need approval. Re-run `npm install`, then
`npm run setup`.

## API won't start: "Invalid environment configuration"

`SESSION_SECRET` is missing or shorter than 32 characters, or `DATABASE_URL` is unset.
`npm run setup` writes `apps/api/.env` with a generated secret. See
[operations.md](operations.md).

## Login works but org-scoped calls return 400 `org_required`

Organization-scoped endpoints require the `x-org-id` header. The web app sets it from the active
org selector; if you call the API directly, include `x-org-id: <orgId>`.

## Import shows rows rejected

Rejected rows are reported individually with a reason. Common causes: missing required columns,
an amount with more decimals than the currency allows, or a remittance line referencing a
`payment_external_id` that has not been imported. Fix and re-import — valid rows already accepted
are not duplicated.

## Approval rejected

- `digest_mismatch` — the allocation changed since you loaded it; reload and re-review.
- `stale_revision` — a newer revision exists; review the latest revision.
- `exceptions_open` — resolve the blocking exception first.
- `403` (segregation of duties) — a different accountant must approve an allocation you created.

## Export says `nothing_to_export`

Only approved, current, not-yet-exported allocations are exported. Approve at least one revision
first.

## Matching didn't run after import

Run it explicitly: `POST /api/v1/matching/run` (or the "Run matching" button). Check
`/api/v1/reports/summary` `jobsByStatus` for `dead` jobs.

## Tests: `prisma` errors on a fresh clone

Run `npm install` then `npm run setup`. The API test suite regenerates the client and migrates an
isolated `test.db` automatically.
