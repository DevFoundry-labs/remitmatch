# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [3.0.0] - 2026-08-28

First public release. This is the initial published version; it deliberately exposes the full
**V3 product contract** rather than a prototype. No earlier public releases exist — the `3.0.0`
version reflects product maturity, not a fabricated release history.

### Added

- **Deterministic matching engine** (`@remitmatch/core`): exact-decimal money, versioned and
  idempotent normalization, exact/normalized reference matching, payer-alias resolution,
  exact-amount and bounded subset-sum candidate generation, rule-based confidence tiers
  (high / review / exception), and explicit evidence for every suggestion.
- **Accounting invariants** enforced structurally: allocations never exceed the payment or an
  invoice's outstanding balance; approved batches always balance; property-based tests cover
  monetary balance, allocation bounds, normalization idempotence, and bounded search.
- **Multi-tenant API** (Fastify + Prisma): authentication, organizations, four roles
  (admin / accountant / reviewer / auditor) with backend RBAC and tenant isolation, CSV import
  with preview/commit/row-level errors and content-digest idempotency, a durable background job
  runner with retry and dead-letter, allocation revisions, revision-bound approvals with stale
  and segregation-of-duties rejection, approved-only deterministic exports (CSV/JSON) with
  idempotent retry, first-class exceptions, and a tamper-evident audit chain.
- **Review workbench** (React): import center, payment list with filters, side-by-side evidence,
  live-balance allocation editing that blocks invalid saves, exception queue, approval, export
  history, and audit explorer. Core flows meet WCAG 2.2 AA practices (labels, focus, roles,
  live regions).
- **Synthetic benchmark**: versioned dataset (127 invoices, 82 labeled payments) with ground
  truth and a deterministic runner reporting precision, coverage, exception detection, and
  invariant violations against release gates.
- Preview-first Xero connector boundary (contract-tested; no live posting).
- Full test suite (unit, property, integration against real SQLite, component), CI, and docs.

### Known limitations

See the README and `docs/` — Xero live-sandbox verification is not included, OCR is out of
scope, and automated tests run on SQLite; the PostgreSQL production path is documented and
portable but not yet covered by automated tests.

[3.0.0]: https://github.com/DevFoundry-labs/remitmatch/releases/tag/v3.0.0
