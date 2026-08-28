# Architecture

RemitMatch is a **modular monolith** organized as npm workspaces. Strong module boundaries give
most of the benefit of services without the operational cost of a distributed system for a first
public release.

```mermaid
flowchart TB
  subgraph web [apps/web · React + Vite]
    UI[Workbench · Imports · Exceptions · Exports · Audit]
  end
  subgraph api [apps/api · Fastify]
    R[Routes /api/v1] --> S[Services]
    S --> DB[(Prisma · SQLite/PostgreSQL)]
    S --> J[Job runner]
    S --> CORE
  end
  subgraph core [packages/core · framework-free]
    CORE[Money · Normalize · Matching · Allocation · CSV]
  end
  UI -->|cookie + x-org-id| R
  BENCH[benchmark] --> CORE
```

## Modules

### `packages/core`
Pure domain logic with no web or database dependency, so it is trivially testable and reusable
(the benchmark and the API both consume it):

- `money.ts` — exact-decimal `Money` (integer minor units + ISO currency).
- `normalize.ts` — deterministic, idempotent, versioned normalization of references, aliases,
  and dates.
- `subset-sum.ts` — bounded subset-sum search (item/node/solution caps).
- `matching.ts` — the deterministic engine producing ranked, evidenced candidates.
- `allocation.ts` — allocation building, invariant validation, and the approval digest.
- `csv.ts` — RFC-4180-ish parsing and formula-injection-safe serialization.

### `apps/api`
Fastify + Prisma. Route handlers are thin; business logic lives in `services/`. Domain
boundaries: identity/orgs, imports/evidence, customers/invoices, payments/remittance,
normalization (via core), matching, allocations/approvals, exceptions/reprocessing,
exports/connectors, audit/reporting, and operations (health, jobs).

### `apps/web`
React + Vite SPA. A small session store holds auth + active org; every request carries the
session cookie and `x-org-id`. The `AllocationEditor` mirrors the server invariants for instant
feedback.

## Cross-cutting decisions

- **Tenant isolation** is enforced at a single choke point (`requirePermission`) that resolves
  the caller's membership for the `x-org-id` org; services always scope queries by that org id.
- **Background work** (matching, and room for exports) runs through a durable `Job` table with
  retry, bounded backoff, and a dead-letter state, so it is observable.
- **Audit** is an append-only, hash-chained log per organization.
- **Money never touches floats** anywhere in the stack; the DB stores `BigInt` minor units.

See [data-model.md](data-model.md), [matching-engine.md](matching-engine.md), and the ADRs under
[adr/](adr/).
