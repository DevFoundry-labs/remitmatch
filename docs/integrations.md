# Integrations

## Accounting connector boundary

RemitMatch's core value is a **file-based** workflow that works with no external accounting
system. A connector boundary exists for future ledger integrations, designed **preview-first**:

- No live ledger posting occurs by default in `v3.0.0`.
- Any future posting must require explicit enablement, a preview, human approval, idempotency,
  reconciliation, and least-privilege scopes.

## Xero (preview-first, contract-tested only)

The Xero connector is scoped as an adapter with a defined contract and error mapping. **No live
Xero sandbox verification is included in this release** — no credentials are bundled and no
posting is performed. The fully-working CSV/JSON export is the production integration path.

To integrate with any accounting system today, use the approved-allocation export
([export-formats.md](export-formats.md)) and import it into your ledger, or build an adapter
against the documented export schema.

## Optional AI (not a dependency)

The product deliberately has **no LLM in its core**. If optional AI is ever added for document
field extraction, it must sit behind a provider interface, use structured schemas, be treated as
untrusted candidate data validated deterministically afterwards, record provenance, require human
review of consequential results, and degrade safely when unavailable. Sensitive financial data
must not be sent to a provider without explicit configuration and a warning.
