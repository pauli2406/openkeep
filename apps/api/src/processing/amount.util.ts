import { normalizeAmountValue } from "./normalization.util";

const buildAmountPattern = (groupings: Array<[separator: string, decimalMark: string]>): string => {
  const sign = "(?:(?<!\\w)[-−](?:[€$£]\\s?)?)?";
  const grouped = groupings.map(
    ([separator, decimalMark]) =>
      `[1-9]\\d{0,2}(?:${separator}\\d{3})+(?:${decimalMark}\\d{1,2})?`,
  );
  const digits = [...grouped, "\\d+(?:[.,]\\d{1,2})?"].join("|");

  // The lookarounds reject a match that is only part of a longer number, such as
  // "123" in "1234.56" or "15.04" in "15.04.2025".
  return `(?<!\\d|\\d[.,'’])${sign}(?:${digits})(?!\\d|[.,'’]\\d)`;
};

const GROUPINGS: Array<[string, string]> = [
  ["\\.", ","],
  [",", "\\."],
  ["['’]", "[.,]"],
  ["[\\u00a0\\u2009\\u202f]", "[.,]"],
];

/**
 * Regex source for one complete amount in running text, without capture groups.
 * A plain space does not join digits: "1 199,00" in a table row is a quantity and a price.
 */
export const AMOUNT_PATTERN = buildAmountPattern(GROUPINGS);

/** Like AMOUNT_PATTERN, but reads "1 234,56" as one amount. For text known to hold an amount. */
const SPACED_AMOUNT_PATTERN = buildAmountPattern([...GROUPINGS, [" ", "[.,]"]]);

const CURRENCY_PATTERN = "(?:€|eur|\\$|usd)";

const TOTAL_AMOUNT = new RegExp(
  "(?:betrag|gesamt(?:betrag)?|summe|total(?: due)?|amount due|zu zahlen)" +
    // Lazy, so that a dash directly before the digits is read as a minus sign first.
    "\\s*[:\\-]??\\s*" +
    `(${CURRENCY_PATTERN}\\s*${SPACED_AMOUNT_PATTERN}|${SPACED_AMOUNT_PATTERN}(?:\\s*${CURRENCY_PATTERN})?)`,
  "i",
);

const AMOUNT_WITH_CURRENCY = new RegExp(`${AMOUNT_PATTERN}\\s*${CURRENCY_PATTERN}`, "i");

const AMOUNT_BESIDE_CURRENCY = new RegExp(
  `${CURRENCY_PATTERN}\\s*${SPACED_AMOUNT_PATTERN}|${SPACED_AMOUNT_PATTERN}\\s*${CURRENCY_PATTERN}`,
  "i",
);

const SPACED_AMOUNT = new RegExp(SPACED_AMOUNT_PATTERN);

/** The amount after a label such as "Gesamtbetrag", as written, with an adjacent currency. */
export const findTotalAmount = (text: string): string | null =>
  text.match(TOTAL_AMOUNT)?.[1] ?? null;

/** The first amount that is followed by a currency, as written. */
export const findAmountWithCurrency = (text: string): string | null =>
  text.match(AMOUNT_WITH_CURRENCY)?.[0] ?? null;

/** The first amount next to a currency, as written: "EUR 149,90" in "inkl. 19 % MwSt. EUR 149,90". */
export const findAmountBesideCurrency = (text: string): string | null =>
  text.match(AMOUNT_BESIDE_CURRENCY)?.[0] ?? null;

/** The value of the first amount in a short text such as "EUR 1.234,56". */
export const findAmountValue = (text: string): number | null =>
  normalizeAmountValue(text.match(SPACED_AMOUNT)?.[0]);
