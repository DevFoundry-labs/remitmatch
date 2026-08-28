## Summary

<!-- What does this change and why? -->

## Type

- [ ] Bug fix
- [ ] Feature
- [ ] Docs
- [ ] Refactor / chore

## Finance-safety checklist

- [ ] No binary floating point for money (used `Money` from `@remitmatch/core`)
- [ ] The engine invents nothing (unsafe/contradictory cases become exceptions)
- [ ] Allocation invariants still hold (property tests where applicable)
- [ ] Authorization enforced in the backend, with negative/tenant tests for new endpoints
- [ ] `@remitmatch/core` stays framework-free

## Verification

- [ ] `npm run verify` passes locally
- [ ] `npm run benchmark` passes the release gates
- [ ] Added/updated tests for this change

## Notes

<!-- Anything reviewers should know; link related issues/ADRs. -->
