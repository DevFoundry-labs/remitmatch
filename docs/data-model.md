# Data model

The schema is defined in [`apps/api/prisma/schema.prisma`](../apps/api/prisma/schema.prisma).
Provider is SQLite for local development and CI; PostgreSQL is the recommended production
database (the schema avoids SQLite-only features so migration is a datasource change).

## Key entities

- **Organization** — tenant root. Every tenant-bound row carries `orgId`.
- **User / Membership / Session** — global users; a membership grants a role
  (`admin` / `accountant` / `reviewer` / `auditor`) within an org; sessions are server-side
  tokens.
- **Customer / PayerAlias** — customers and their normalized payer aliases.
- **Invoice** — reference, normalized reference, currency, `amountMinor`, `outstandingMinor`,
  dates, status; unique per `(orgId, externalId)`.
- **Payment / RemittanceLine** — bank payment plus attached remittance; unique per
  `(orgId, externalId)`; `lastMatchJson` snapshots the most recent match for the workbench.
- **ImportBatch / ImportRow** — an import with per-row results; unique per `(orgId, digest)` for
  idempotent replay.
- **MatchingPolicy** — versioned tolerances and segregation-of-duties flag.
- **Allocation / AllocationRevision / AllocationLine** — the working allocation for a payment
  and its immutable revisions; each revision has a `digest` and stored `evidenceJson`.
- **Approval** — one per revision, storing digest, policy version, approver, timestamp.
- **ExportBatch / ExportItem** — an export and the revisions it contains.
- **Exception / ExceptionNote** — first-class, typed, owned, recoverable.
- **AuditEvent** — append-only, hash-chained per org.
- **IdempotencyKey** — unique per `(orgId, scope, key)` for safe replay of exports.
- **Job** — durable background work with attempts, backoff (`runAfter`), and dead-letter status.

## Money & identifiers

- Monetary columns are `BigInt` **minor units** plus a currency string — never floats.
- Public identifiers are UUIDs (`crypto.randomUUID`), not enumerable integers.

## Invariants (enforced in code and tested)

```text
sum(approved allocation lines) + approved residual = payment amount
0 <= allocation line amount <= invoice eligible outstanding balance
currency relationships obey the configured policy (no silent conversion)
an approval references exactly one immutable allocation revision (by digest)
an export references an approved, current (non-stale) revision
a source digest / idempotency key cannot create a duplicate logical record
an organization cannot access another organization's objects
```

Property-based tests cover monetary balance, allocation bounds, normalization idempotence, and
bounded subset-sum. Integration tests cover migrations from empty, RBAC, tenant isolation,
import replay, approval/stale rejection, export idempotency, and the audit chain. These run
against SQLite; the PostgreSQL path is portable by design but not yet covered by automated tests.

## Migrations

Prisma migrations live in `apps/api/prisma/migrations`. `npm run setup` applies them with
`prisma migrate deploy`. See [backup-restore.md](backup-restore.md) for upgrade guidance.
