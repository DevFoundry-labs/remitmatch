# Export formats

Exports contain **only approved, current, not-yet-exported** allocation revisions. Each export
is deterministically ordered and carries a content digest for tamper-evidence. Creating an
export with an `idempotencyKey` is safe to retry — the same batch is returned rather than a
duplicate. Downloads regenerate the content and re-verify the digest (`x-digest-verified`).

CSV exports are protected against spreadsheet **formula injection**: any value beginning with
`=`, `+`, `-`, `@`, tab, or CR is prefixed with a single quote.

## Row schema (CSV and JSON)

One row per allocation line.

| Column                | Description |
| --------------------- | ----------- |
| `org_id`              | Organization id. |
| `export_batch_id`     | The export batch. |
| `payment_id`          | Internal payment id. |
| `payment_external_id` | Source payment id. |
| `payer_name`          | Payer as recorded. |
| `currency`            | ISO 4217 code. |
| `payment_amount`      | Exact decimal payment amount. |
| `invoice_id`          | Internal invoice id. |
| `invoice_reference`   | Invoice reference. |
| `allocation_amount`   | Exact decimal amount applied to this invoice. |
| `residual`            | Payment amount minus total allocated (≥ 0). |
| `residual_type`       | `none` \| `rounding_or_fee` \| `overpayment_or_unapplied`. |
| `revision_digest`     | Digest of the approved allocation revision. |
| `approval_id`         | Approval record id. |
| `approved_by`         | Approving user id. |
| `approved_at`         | ISO timestamp. |

### CSV example

```csv
org_id,export_batch_id,payment_id,payment_external_id,payer_name,currency,payment_amount,invoice_id,invoice_reference,allocation_amount,residual,residual_type,revision_digest,approval_id,approved_by,approved_at
<org>,<batch>,<pay>,PAY-1,Acme Inc,USD,500.00,<inv>,INV-1001,500.00,0.00,none,<digest>,<approval>,<user>,2026-08-28T10:00:00.000Z
```

### JSON

The JSON export is an array of objects with the same fields, pretty-printed and deterministically
ordered.

## Guarantees

- **Deterministic**: identical approved data always produces byte-identical output.
- **Digested**: `revision_digest` binds each row to the exact reviewed revision; the batch digest
  covers the whole payload.
- **Idempotent**: repeated export creation with the same key returns the original batch.
- **Approved-only**: unapproved or superseded revisions are never exported.
