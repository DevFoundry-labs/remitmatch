import {
  Money,
  normalizeAlias,
  type CustomerRecord,
  type InvoiceRecord,
  type PaymentRecord,
  type RemittanceLine,
} from '@remitmatch/core';
import type {
  Customer,
  Invoice,
  PayerAlias,
  Payment,
  RemittanceLine as DbRemittanceLine,
} from '@prisma/client';

export function customerToRecord(customer: Customer, aliases: PayerAlias[]): CustomerRecord {
  const normalizedAliases = new Set<string>();
  normalizedAliases.add(normalizeAlias(customer.name));
  for (const a of aliases) normalizedAliases.add(a.normalized);
  normalizedAliases.delete('');
  return { id: customer.id, name: customer.name, normalizedAliases: [...normalizedAliases] };
}

export function invoiceToRecord(invoice: Invoice): InvoiceRecord {
  return {
    id: invoice.id,
    customerId: invoice.customerId,
    reference: invoice.reference,
    normalizedRef: invoice.normalizedRef,
    currency: invoice.currency,
    amount: Money.fromMinor(invoice.amountMinor, invoice.currency),
    outstanding: Money.fromMinor(invoice.outstandingMinor, invoice.currency),
    issueDate: invoice.issueDate,
    dueDate: invoice.dueDate,
  };
}

export function paymentToRecord(payment: Payment, remittance: DbRemittanceLine[]): PaymentRecord {
  const remittanceLines: RemittanceLine[] = remittance.map((r) => ({
    reference: r.reference,
    amount: r.amountMinor === null ? null : Money.fromMinor(r.amountMinor, payment.currency),
    note: r.note,
  }));
  return {
    id: payment.id,
    payerName: payment.payerName,
    currency: payment.currency,
    amount: Money.fromMinor(payment.amountMinor, payment.currency),
    valueDate: payment.valueDate,
    bankReference: payment.bankReference,
    statedCustomerId: payment.statedCustomerId,
    remittanceLines,
  };
}
