# 2. Node/TypeScript stack with SQLite locally and PostgreSQL in production

Date: 2026-08-28

## Status

Accepted

## Context

RemitMatch needs exact financial correctness, a testable framework-free domain, a real API, a
web review workbench, and a reproducible local setup that runs anywhere with minimal
prerequisites. The team's build environment had Node.js available but not Python, Docker, or a
local PostgreSQL server, and fabricating verification results is unacceptable.

## Decision

- Implement the whole stack in **TypeScript** as an npm-workspaces modular monolith:
  `packages/core` (framework-free domain), `apps/api` (Fastify + Prisma), `apps/web`
  (React + Vite), and a `benchmark`.
- Use **SQLite** via Prisma for local development, automated tests, and CI, and document
  **PostgreSQL** as the production database (the schema avoids SQLite-only features so switching
  is a datasource change). PostgreSQL-in-container and image builds are exercised in CI rather
  than claimed as locally verified.
- Represent money as **BigInt minor units + ISO currency**, never floating point.
- Keep the matching engine **deterministic and LLM-free**.

## Consequences

- The product runs and is fully testable on any machine with Node 20+ and no external services.
- Automated tests validate real database behavior (SQLite) locally and PostgreSQL in CI; teams
  must validate the PostgreSQL/container path in their own environment before production.
- A single language across the stack reduces context switching and lets the domain package be
  reused by both the API and the benchmark.
