# Matching engine

The engine (`packages/core/src/matching.ts`) is deterministic and framework-free. Given one
payment plus the pool of open invoices and customers, it returns ranked allocation candidates —
each with the exact rules that produced it — and any exception signals. There is **no LLM and no
randomness**: identical inputs always produce identical output.

## Pipeline

1. **Guard** — a non-positive payment amount is an `invalid_amount` exception.
2. **Currency scoping** — only same-currency invoices are eligible; a payment with no same-
   currency invoices raises `currency_mismatch`. Currency is never silently converted.
3. **Customer resolution** — a stated customer id wins; otherwise the normalized payer name is
   matched against customer aliases. Multiple matches → `ambiguous_customer`; no match and no
   remittance → `unknown_payer`.
4. **Candidate generation** across strategies:
   - **Reference** — normalized invoice references from remittance lines (or the bank reference)
     mapped to invoices; allocates the stated amount (or the outstanding).
   - **Exact amount** — a single invoice whose outstanding equals the payment.
   - **Subset-sum** — bounded search over the customer's open invoices summing to the payment.
5. **Allocation building** caps every line at the invoice's outstanding and at the remaining
   payment, so over-allocation is structurally impossible.
6. **Confidence classification** and **cross-strategy ambiguity** resolution (below).
7. **Ranking** — by confidence tier, then evidence score, then a deterministic tie-break.

## Confidence tiers

- **high** — uniquely supported by strong deterministic evidence, customer resolved, fully
  applied (residual zero).
- **review** — plausible but incomplete or competing (unresolved customer, overpayment,
  partial), or a human edit.
- **exception** — unsafe, impossible, contradictory, or policy-blocked.

No tier bypasses accountant approval.

## Evidence

Every candidate carries an evidence list, e.g. `exact_reference_match`,
`normalized_reference_match`, `remittance_amount_reconciled`, `customer_resolved_alias`,
`exact_amount_single_invoice`, `subset_sum_unique`, `date_proximity`, `fully_applied`. Weights
are centralized in `policy.ts` for auditability, and the workbench renders them verbatim.

## Ambiguity that authoritative evidence resolves

If two or more different allocations each fully reconcile a payment, the engine will not guess —
it demotes them to review and raises `ambiguous_allocation` — **unless** exactly one allocation
is backed by *authoritative* evidence (a remittance reference). An exact reference match beats a
coincidental amount/subset collision, so clearly-referenced payments stay high-confidence while
"one invoice of 500 vs two of 250" is correctly flagged as ambiguous.

## Resource bounds

Subset-sum is bounded three ways — maximum items considered, maximum DFS nodes, and maximum
solutions collected — and reports when a bound truncated the search. This makes candidate
generation safe on hostile or unusually large inputs. Defaults live in `policy.ts` and are
configurable per organization (versioned).
