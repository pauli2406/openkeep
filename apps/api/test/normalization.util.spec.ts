import { describe, expect, it } from "vitest";

import {
  normalizeAmountValue,
  normalizeCurrencyCode,
  parseDateOnly,
  tagSlug,
} from "../src/processing/normalization.util";

describe("normalization.util", () => {
  it("parses date-only values into UTC calendar dates", () => {
    expect(parseDateOnly("15.04.2025")?.toISOString().slice(0, 10)).toBe("2025-04-15");
    expect(parseDateOnly("2025-03-02")?.toISOString().slice(0, 10)).toBe("2025-03-02");
    expect(parseDateOnly("im Nov. 25")?.toISOString().slice(0, 10)).toBe("2025-11-01");
  });

  it("does not let free-form month text fall through to native Date parsing", () => {
    expect(parseDateOnly("Fellbach, im Nov. 25")?.toISOString().slice(0, 10)).toBe("2025-11-01");
    expect(parseDateOnly("im unbekannt 25")).toBeNull();
  });

  it.each([
    ["15. März 2024", "2024-03-15"],
    ["15.März 2024", "2024-03-15"],
    ["15 January 2024", "2024-01-15"],
    ["1st of May 2024", "2024-05-01"],
    ["3. Dez. 24", "2024-12-03"],
    ["15-Mar-2024", "2024-03-15"],
    ["Musterstadt, den 7. Mrz. 2024", "2024-03-07"],
    ["Bescheid Nr. 12 vom 15. März 2024", "2024-03-15"],
    ["15.04.2024 (30 Tage ab Rechnungsdatum)", "2024-04-15"],
    ["March 15, 2024", "2024-03-15"],
    ["Due March 15, 2024", "2024-03-15"],
    ["Jan. 5th 2024", "2024-01-05"],
    ["am 01.02.2025", "2025-02-01"],
    ["01. 02. 2025", "2025-02-01"],
    ["15.04.2025 (Dienstag)", "2025-04-15"],
    ["02.04.2024 für März 2024", "2024-04-02"],
    ["04/15/2025", "2025-04-15"],
    ["15/04/2025", "2025-04-15"],
    ["1.2.25", "2025-02-01"],
    ["2025/03/02", "2025-03-02"],
    ["2025-03-02T00:30:00+02:00", "2025-03-02"],
    ["2025-03", "2025-03-01"],
    ["März 2024", "2024-03-01"],
    ["Abrechnung Mai 2024", "2024-05-01"],
  ])("reads the complete date in %j", (raw, expected) => {
    expect(parseDateOnly(raw)?.toISOString().slice(0, 10)).toBe(expected);
  });

  it.each(["31. Februar 2024", "31.02.2025", "2025-13-01", "12", "1.2", "Foo 12 2024", "15.04.20251"])(
    "does not invent a date for %j",
    (raw) => {
      expect(parseDateOnly(raw)).toBeNull();
    },
  );

  it.each([
    "12 Monate ab 1. Juli 2024",
    "14 Tage nach 01.02.2025",
    "innerhalb von 30 Tagen ab Rechnungsdatum 01.02.2025",
    "30 days from March 15, 2024",
  ])("does not take the start of a period for the deadline in %j", (raw) => {
    expect(parseDateOnly(raw)).toBeNull();
  });

  it("normalizes localized amount formats", () => {
    expect(normalizeAmountValue("1.234,56")).toBe(1234.56);
    expect(normalizeAmountValue("1,234.56")).toBe(1234.56);
    expect(normalizeAmountValue("42,50")).toBe(42.5);
    expect(normalizeAmountValue("12.345,67")).toBe(12345.67);
  });

  it("reads a single separator before exactly three digits as a thousands separator", () => {
    expect(normalizeAmountValue("1.234")).toBe(1234);
    expect(normalizeAmountValue("1,234")).toBe(1234);
    expect(normalizeAmountValue("1.234.567")).toBe(1234567);
    expect(normalizeAmountValue("-1.234")).toBe(-1234);
    expect(normalizeAmountValue("1.23")).toBe(1.23);
    expect(normalizeAmountValue("0.125")).toBe(0.13);
    expect(normalizeAmountValue("1234.567")).toBe(1234.57);
    expect(normalizeAmountValue("15.04.2025")).toBeNull();
  });

  it("normalizes currencies to ISO-like codes", () => {
    expect(normalizeCurrencyCode("€")).toBe("EUR");
    expect(normalizeCurrencyCode("usd")).toBe("USD");
    expect(normalizeCurrencyCode("GBP")).toBe("GBP");
  });

  it("finds the currency next to an amount", () => {
    expect(normalizeCurrencyCode("1.234,56 EUR")).toBe("EUR");
    expect(normalizeCurrencyCode("-$50.00")).toBe("USD");
    expect(normalizeCurrencyCode("1234.56")).toBeNull();
  });

  it.each([
    ["149,90 € inkl. MwSt.", "EUR"],
    ["EUR 1.234,56 inkl. 19 % MwSt.", "EUR"],
    ["149,90EUR brutto", "EUR"],
    ["Total due 89.90 USD", "USD"],
    ["1'250.00 CHF netto", "CHF"],
    ["Fr. 12.50", "CHF"],
    ["100 USD (92,50 EUR)", "USD"],
    ["US$ 20.00 per month", "USD"],
    ["US-Dollar", "USD"],
    ["20,00 US Dollar", "USD"],
    ["1.499,00 DKK inkl. moms", "DKK"],
    ["PLN 1 200,00 brutto", "PLN"],
    ["sek", "SEK"],
    ["XBT", "XBT"],
  ])("reads the currency in %j", (raw, expected) => {
    expect(normalizeCurrencyCode(raw)).toBe(expected);
  });

  it.each(["42,50 inkl. MwSt.", "12,00 pro Monat", "siehe Anlage", "n/a", "CA$ 20.00", "all 3 items"])(
    "does not invent a currency for %j",
    (raw) => {
      expect(normalizeCurrencyCode(raw)).toBeNull();
    },
  );

  describe("tagSlug", () => {
    it("collapses case and punctuation variants onto one slug", () => {
      expect(tagSlug("Rechnung")).toBe("rechnung");
      expect(tagSlug("rechnung")).toBe("rechnung");
      expect(tagSlug("Rechnung!")).toBe("rechnung");
      expect(tagSlug("Umsatz Steuer")).toBe(tagSlug("umsatz-steuer"));
      expect(tagSlug("  Krankenkasse  ")).toBe("krankenkasse");
    });

    it("hashes names slugify cannot transliterate instead of returning an empty slug", () => {
      // Pinned: migration 0020 rewrites stored empty slugs with the same
      // sha256-over-normalized-name recipe in SQL, so this value must not
      // drift without the migration changing too.
      expect(tagSlug("日本語")).toBe("tag-77710aedc74ecfa3");
      expect(tagSlug("  日本語  ")).toBe("tag-77710aedc74ecfa3");
      expect(tagSlug("🎉")).toMatch(/^tag-[0-9a-f]{16}$/);
      expect(tagSlug("🎉")).not.toBe(tagSlug("日本語"));
    });
  });
});
