# Security model

RemitMatch treats uploaded bank, customer, invoice, and remittance records as sensitive
financial data. This document is the threat model and the mitigations shipped in `v3.0.0`.

## Threats and mitigations

| Threat | Mitigation |
| --- | --- |
| Cross-tenant data exposure | Single `requirePermission` choke point resolves the caller's membership for `x-org-id`; all service queries are scoped by that `orgId`. Tested by tenant-isolation integration tests. |
| Broken object-level authorization | Role→permission matrix enforced in the backend on every protected route; negative tests included. |
| Malicious CSV uploads | Content-validated parsing; per-row validation; body size limit (15MB). |
| CSV formula injection | Export escaping prefixes `= + - @`, tab, CR with a quote. Unit-tested. |
| Parser / resource exhaustion | Bounded subset-sum (item/node/solution caps); bounded body size. |
| Replay / duplicate exports | Content-digest import idempotency; `IdempotencyKey` for exports; `external_id` upserts. |
| Stale / forged approvals | Approval bound to the revision digest; stale (superseded) and digest-mismatch approvals rejected; segregation-of-duties default. |
| Race conditions on edit/approve | Optimistic concurrency via `expectedRevisionNumber`; approval re-checks current revision. |
| Log leakage of financial data | Structured logging; sensitive values are not logged; errors return safe messages with a request id. |
| SQL injection | Prisma parameterized queries only. |
| Session issues | Server-side session tokens, httpOnly cookies, `sameSite=lax`, secure cookies in production, configurable CORS with credentials. |
| Secret leakage | No secrets in the repo; `.env` is gitignored; `.env.example` has names only; startup validates `SESSION_SECRET` length. |
| Tamper with history | Append-only, hash-chained audit events; `/audit/verify` detects breaks. |

## Configuration hardening

- `SESSION_SECRET` must be ≥ 32 chars or the process refuses to start.
- Set `COOKIE_SECURE=true` and run behind TLS in production.
- Restrict `CORS_ORIGIN` to the real web origin(s).
- Helmet sets secure response headers.

## Not claimed

RemitMatch makes **no compliance certification claim**. Operators are responsible for encryption
at rest, secret management, network controls, and regulatory obligations. See
[operations.md](operations.md).
