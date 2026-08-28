import { Money } from '@remitmatch/core';

/** Convert a DB BigInt minor-unit column + currency into a core Money. */
export function toMoney(minor: bigint, currency: string): Money {
  return Money.fromMinor(minor, currency);
}

/** Convert a core Money to the BigInt minor-unit value stored in the DB. */
export function toMinor(money: Money): bigint {
  return money.minor;
}
