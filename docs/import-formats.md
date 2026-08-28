# Import formats

All imports are UTF-8 CSV with a header row. Files are validated by **content**, not just
extension. An import is **idempotent by content digest**: re-uploading the identical file never
creates duplicates. Rows are upserted by their `external_id`, so re-importing a corrected file
updates records in place. Invalid rows are reported per-row while valid rows are still accepted
(safe partial acceptance).

Use **Preview** first to see per-row validation without writing anything, then **Import**.

## Customers (`customers`)

| Column    | Required | Notes |
| --------- | -------- | ----- |
| `name`    | yes      | Customer display name. Matched to itself on re-import. |
| `aliases` | no       | Payer aliases separated by `;` or `|`. Normalized for payer matching. |

```csv
name,aliases
Acme,Acme Inc;Acme Corporation
Globex,Globex LLC
```

## Invoices (`invoices`)

| Column         | Required | Notes |
| -------------- | -------- | ----- |
| `external_id`  | yes      | Stable source id; the idempotency key for upsert. |
| `reference`    | yes      | Human invoice reference (e.g. `INV-1001`). |
| `currency`     | yes      | ISO 4217 code (e.g. `USD`). |
| `amount`       | yes      | Exact decimal; precision must match the currency. |
| `outstanding`  | no       | Eligible balance; defaults to `amount`. |
| `customer_name`| no       | Links to a customer by name if present. |
| `issue_date`   | no       | `YYYY-MM-DD` (or DMY numeric). |
| `due_date`     | no       | `YYYY-MM-DD` (or DMY numeric). |

```csv
external_id,reference,currency,amount,outstanding,customer_name,due_date
INV-1001,INV-1001,USD,500.00,500.00,Acme,2024-03-01
```

## Payments (`payments`)

| Column          | Required | Notes |
| --------------- | -------- | ----- |
| `external_id`   | yes      | Stable bank/source id; idempotency key. |
| `payer_name`    | yes      | Name as it appears on the bank record. |
| `currency`      | yes      | ISO 4217 code. |
| `amount`        | yes      | Exact decimal. |
| `value_date`    | no       | Payment date. |
| `bank_reference`| no       | Free-text bank reference. |
| `customer_name` | no       | Explicit customer, if the source states one. |

```csv
external_id,payer_name,currency,amount,value_date,bank_reference
PAY-1,Acme Inc,USD,500.00,2024-03-02,WIRE-1
```

## Remittance advice (`remittance`)

Attach remittance lines to a payment by its `external_id`. Re-importing a line with the same
reference replaces the previous one for that payment.

| Column                 | Required | Notes |
| ---------------------- | -------- | ----- |
| `payment_external_id`  | yes      | Must match an imported payment. |
| `reference`            | no       | Invoice reference the payer cited. |
| `amount`               | no       | Amount cited for that reference. |
| `note`                 | no       | Free text. |

```csv
payment_external_id,reference,amount
PAY-1,INV-1001,500.00
```

## Amount & date rules

- Amounts are parsed to exact minor units; more decimal places than the currency allows is a
  **row error** (never silent rounding). Thousands separators are tolerated.
- Numeric dates default to day/month/year; ISO `YYYY-MM-DD` is always accepted and preferred.
