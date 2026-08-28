# Governance

RemitMatch is an open-source project maintained by DevFoundry-labs.

## Roles

- **Maintainers** review and merge changes, cut releases, and steward the roadmap. They are
  responsible for keeping the finance-safety invariants intact.
- **Contributors** propose changes via pull requests.

## Decision making

Routine changes are decided by maintainer review of pull requests. Changes that affect financial
correctness — money handling, allocation invariants, approval binding, confidence policy, or
export schemas — require:

1. A design note or ADR under [docs/adr/](docs/adr/) for non-trivial changes.
2. Tests demonstrating the invariant still holds (property tests where applicable).
3. Explicit maintainer sign-off.

## Releases

- Semantic Versioning. Breaking API/schema changes bump the major version.
- Each release updates [CHANGELOG.md](CHANGELOG.md), passes CI and the benchmark release gates,
  and is published as a tagged GitHub Release.

## Changing this document

Amendments are proposed via pull request and accepted by maintainer consensus.
