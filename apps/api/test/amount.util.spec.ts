import { describe, expect, it } from "vitest";

import { findAmountValue, findTotalAmount } from "../src/processing/amount.util";

describe("findTotalAmount", () => {
  it.each([
    ["Total: 1234.56 EUR", "1234.56 EUR", 1234.56],
    ["Gesamtbetrag: 1234,56 EUR", "1234,56 EUR", 1234.56],
    ["Summe 1.234,56 €", "1.234,56 €", 1234.56],
    ["Total: $1,234.56", "$1,234.56", 1234.56],
    ["Betrag: 12.345.678,90 EUR", "12.345.678,90 EUR", 12345678.9],
    ["Total due: 1,234,567.89 USD", "1,234,567.89 USD", 1234567.89],
    ["Gesamtbetrag: 1 234,56 EUR", "1 234,56 EUR", 1234.56],
    ["Gesamtbetrag: 1\u202f234,56 EUR", "1\u202f234,56 EUR", 1234.56],
    ["Total: 1'234.50", "1'234.50", 1234.5],
    ["Total: 1’234.50", "1’234.50", 1234.5],
    ["Betrag: 1.234 EUR", "1.234 EUR", 1234],
    ["Total: 1,234 USD", "1,234 USD", 1234],
    ["Betrag: 1.23 EUR", "1.23 EUR", 1.23],
    ["Betrag: 1,5 EUR", "1,5 EUR", 1.5],
    ["Betrag: 0,99 EUR", "0,99 EUR", 0.99],
    ["Betrag: 25000 EUR", "25000 EUR", 25000],
    ["Betrag: 1234,- EUR", "1234", 1234],
    ["Total: 1234.56.", "1234.56", 1234.56],
    ["Total: 1234.56EUR inkl. 19 % MwSt", "1234.56EUR", 1234.56],
    ["Summe 1234,56 1469,13", "1234,56", 1234.56],
    ["Gesamtbetrag\n1234,56 EUR", "1234,56 EUR", 1234.56],
  ])("reads %j", (text, raw, value) => {
    expect(findTotalAmount(text)).toBe(raw);
    expect(findAmountValue(raw)).toBe(value);
  });

  it.each([
    ["Gesamtbetrag: -1.234,56 EUR", -1234.56],
    ["Gesamtbetrag −1234,56 EUR", -1234.56],
    ["Total: EUR -1234.56", -1234.56],
    ["Total: -$1,234.56", -1234.56],
    ["Total - 1234.56 EUR", 1234.56],
    ["Total-1234.56 EUR", 1234.56],
  ])("tells the sign in %j from a separator dash", (text, value) => {
    expect(findAmountValue(findTotalAmount(text) ?? "")).toBe(value);
  });

  it.each([
    "Total due 15.04.2025",
    "Betrag 1.2345",
    "Betrag 0,1234 EUR",
    "Total: 1.234,567",
    "Total: n/a",
  ])("does not return part of a longer number in %j", (text) => {
    expect(findTotalAmount(text)).toBeNull();
  });
});

describe("findAmountValue", () => {
  it("returns null for a number the archive cannot store", () => {
    expect(findAmountValue("4111111111111111")).toBeNull();
  });
});
