# The workflow

## Trigger

An authorized user imports bank payments plus the corresponding open invoices, customer master,
and remittance advice.

## Steps

1. **Import** (`accountant`/`admin`) — CSV for customers, invoices, payments, and remittance.
   Preview shows per-row validation; commit is idempotent by content digest. Importing payments
   or remittance queues matching jobs.
2. **Match** — `POST /api/v1/matching/run` processes pending payments through the deterministic
   engine, writing an allocation revision for the best candidate and materializing exception
   signals as `Exception` rows.
3. **Review** (`accountant`/`reviewer`) — the workbench shows each payment, its candidate
   allocation, side-by-side remittance evidence, and every contributing rule. Reviewers add,
   remove, or change lines with live balance feedback; invalid allocations cannot be saved. An
   edit creates a new revision and supersedes any prior approval.
4. **Handle exceptions** — assign an owner, add notes, and resolve. Blocking exceptions must be
   resolved before approval.
5. **Approve** (`accountant`) — approval is bound to the exact revision digest. Stale, digest-
   mismatched, self-approved (under segregation of duties), or exception-blocked approvals are
   rejected.
6. **Export** (`accountant`) — approved, current, not-yet-exported allocations are exported to
   CSV/JSON; deterministic, digested, and idempotent by key.
7. **Audit** (`auditor` and all) — the append-only, hash-chained event log explains what
   happened, who acted, and why; `/audit/verify` checks chain integrity.

## Success state

A payment is complete only when its source and normalization are durable, its allocation is
balanced under the currency policy, invoice constraints pass, blocking exceptions are resolved,
the exact revision is approved by an authorized accountant, the approved batch export succeeds
and is recorded, and the audit trail can explain the whole path.

## Replay & recovery

Import replay is idempotent (content digest + `external_id` upsert). Matching jobs are retryable
with bounded backoff and a dead-letter state. Concurrent edits use optimistic concurrency
(`expectedRevisionNumber`). Export retries with the same idempotency key never duplicate.
