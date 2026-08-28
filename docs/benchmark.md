# Benchmark

A safe, synthetic, versioned benchmark measures matching quality with labeled ground truth. It
is clearly synthetic and contains no real financial data.

## Dataset

Generated deterministically by [`benchmark/generate.ts`](../benchmark/generate.ts) into
`benchmark/data/` (committed). Composition: 12 customers with aliases, **127 invoices**,
**82 labeled payments** spanning one-to-one, one-to-many, unique-amount, partial, fee/deduction,
overpayment, unknown-payer, currency-mismatch, and competing-subset cases, plus a duplicate
source row to exercise import idempotency. Ground truth is in `benchmark/data/ground-truth.json`.

Regenerate (byte-identical) with:

```bash
npm run benchmark:generate
node benchmark/verify-dataset.mjs   # asserts >=100 invoices, >=75 payments, all case kinds
```

## Runner

[`benchmark/run.ts`](../benchmark/run.ts) runs the real matching engine on every payment and
scores it against ground truth:

```bash
npm run benchmark
```

It writes `benchmark/results.json` and exits non-zero if the release gates fail.

## Metrics reported

- **High-confidence precision** — of payments the engine labels `high`, the fraction whose
  allocation matches ground truth.
- **Coverage / recall** — of definite ground-truth allocations, the fraction the engine's best
  candidate matches (reported separately from precision; never conflated).
- **Exception detection** — of labeled exception cases, the fraction the engine does not
  mislabel as high-confidence.
- **Invariant violations** — allocations validated against the accounting invariants; must be 0.
- **Manual-handling rate** — a proxy for review effort (review + exception outcomes / total),
  clearly labeled a proxy, not a business "time saved" figure.

## Measured results (this repository)

| Metric | Result |
| --- | --- |
| High-confidence precision | 100% (59/59) |
| Coverage / recall | 93.1% (67/72) |
| Exception detection | 100% (10/10) |
| Invariant violations | 0 |
| Manual-handling rate | 28% |
| Runtime | ~25 ms |
| Environment | Node v24, win32 |

## Release gates

- High-confidence precision ≥ **90%** — pass.
- Zero invariant violations — pass.

Numbers are reproducible from the committed dataset and runner. We do not publish a business ROI
or "% time saved" claim; the manual-handling rate is an explicit proxy.
