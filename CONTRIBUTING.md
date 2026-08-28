# Contributing to RemitMatch

Thanks for your interest in improving RemitMatch. This project handles financial data, so
correctness and safety come before features.

## Getting started

```bash
npm install
npm run setup
npm run verify   # must pass before you push
```

## Ground rules

- **Never use binary floating point for money.** Use the `Money` type in `@remitmatch/core`.
- **Never let the engine invent facts** (write-offs, deduction reasons, exchange rates,
  customer identities). Unsafe or contradictory situations must become exceptions.
- **Keep the matching engine framework-free.** `packages/core` must not depend on Fastify,
  Prisma, or React.
- **Authorization is enforced in the backend**, not just by hiding UI. Add negative and
  tenant-isolation tests for any new protected endpoint.
- **Trace requirements to tests.** New behavior needs unit/property/integration coverage; new
  invariants need property tests.

## Workflow

1. Branch from `main`.
2. Make focused commits using [Conventional Commits](https://www.conventionalcommits.org/)
   (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`).
3. Run `npm run verify` and `npm run benchmark` locally.
4. Open a pull request using the template. CI must be green.

## Tests

- `npm test -w @remitmatch/core` — domain unit + property tests
- `npm test -w @remitmatch/api` — API integration tests (real SQLite)
- `npm test -w @remitmatch/web` — component tests
- `npm run benchmark` — synthetic benchmark with release gates

Flaky tests are bugs; fix the root cause rather than retrying. Do not skip core tests.

## Reporting issues

Use the issue templates for bugs, features, and matching-rule/reporting problems. For security
issues, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.
