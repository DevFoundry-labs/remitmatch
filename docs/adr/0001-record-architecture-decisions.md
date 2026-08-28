# 1. Record architecture decisions

Date: 2026-08-28

## Status

Accepted

## Context

We want a lightweight, durable record of the significant technical decisions behind RemitMatch,
so future contributors understand *why* the system is shaped the way it is — especially decisions
that affect financial correctness.

## Decision

We use Architecture Decision Records (ADRs), one Markdown file per decision under
`docs/adr/`, in the style popularized by Michael Nygard. Each ADR captures context, the
decision, and its consequences. Changes that affect money handling, allocation invariants,
approval binding, confidence policy, or export schemas require an ADR (see
[GOVERNANCE.md](../../GOVERNANCE.md)).

## Consequences

- Decisions are discoverable and reviewable in version control.
- New ADRs supersede older ones rather than editing history.
