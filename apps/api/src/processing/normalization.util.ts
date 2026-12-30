import { createHash } from "crypto";

import slugify from "slugify";

const currencyAliases: Record<string, string> = {
  "€": "EUR",
  eur: "EUR",
  euro: "EUR",
  euros: "EUR",
  "$": "USD",
  usd: "USD",
  us$: "USD",
  usdollar: "USD",
  gbp: "GBP",
  "£": "GBP",
  chf: "CHF",
  fr: "CHF",
};

const monthMap: Record<string, number> = {
  jan: 1,
  january: 1,
  januar: 1,
  feb: 2,
  february: 2,
  februar: 2,
  mar: 3,
  march: 3,
  maerz: 3,
  märz: 3,
  mär: 3,
  mrz: 3,
  apr: 4,
  april: 4,
  may: 5,
  mai: 5,
  jun: 6,
  june: 6,
  juni: 6,
  jul: 7,
  july: 7,
  juli: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  oktober: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
  dez: 12,
  dezember: 12,
};

export const toUtcDateOnly = (year: number, month: number, day: number): Date | null => {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return null;
  }

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return null;
  }

  return parsed;
};

// Only real month names: "Nr. 12 vom 15. März" must not be read as "12 vom 15".
const MONTH_NAME = `(?:${Object.keys(monthMap)
  .sort((left, right) => right.length - left.length)
  .join("|")})(?![a-zäöüß])`;

const toFullYear = (year: string): number =>
  year.length === 2 ? Number(`20${year}`) : Number(year);

type CalendarDate = { year: number; month: number | undefined; day: number };

const FULL_DATE_FORMATS: Array<{
  pattern: RegExp;
  read: (match: RegExpMatchArray) => CalendarDate;
}> = [
  {
    pattern: /(?<!\d)(\d{4})([-/.])(\d{1,2})\2(\d{1,2})(?!\d)/g,
    read: ([, year, , month, day]) => ({
      year: Number(year),
      month: Number(month),
      day: Number(day),
    }),
  },
  {
    pattern:
      /(?<!\d|\d[./-])(\d{1,2})(?:[/-]|\.\s?)(\d{1,2})(?:[/-]|\.\s?)(\d{4}|\d{2})(?!\d|[./-]\d)/g,
    read: ([text, first, second, year]) => {
      const monthFirst = text.includes("/") && Number(first) <= 12;
      return {
        year: toFullYear(year!),
        month: Number(monthFirst ? first : second),
        day: Number(monthFirst ? second : first),
      };
    },
  },
  {
    // "15. März 2024", "15th of January 2024", "15-Mar-24"
    pattern: new RegExp(
      String.raw`(?<!\d|\d[.,])(\d{1,2})(?:st|nd|rd|th|\.)?[-\s]*(?:of\s+)?(${MONTH_NAME})\.?[-\s]+(\d{4}|\d{2})(?!\d|[.,:]\d)`,
      "gi",
    ),
    read: ([, day, month, year]) => ({
      year: toFullYear(year!),
      month: monthMap[month!.toLowerCase()],
      day: Number(day),
    }),
  },
  {
    // "January 15, 2024"; the comma is already gone.
    pattern: new RegExp(
      String.raw`(?<![a-zäöüß])(${MONTH_NAME})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\s+(\d{4})(?!\d)`,
      "gi",
    ),
    read: ([, month, day, year]) => ({
      year: Number(year),
      month: monthMap[month!.toLowerCase()],
      day: Number(day),
    }),
  },
];

/** "30 Tage ab Rechnungsdatum 15.03.2024": the date starts a period, and the period's end is not written. */
const PERIOD_BEFORE_DATE =
  /\d\s*(?:tage?n?|wochen?|monate?n?|jahre?n?|days?|weeks?|months?|years?)\s+(?:ab|nach|seit|from|after)\s/i;

/** The first date in a short text such as "Fällig am 15. März 2024". A month alone means its first day. */
export const parseDateOnly = (raw: string | null | undefined): Date | null => {
  if (!raw?.trim()) {
    return null;
  }

  const normalized = raw.normalize("NFC").trim().replace(/,\s+/g, " ");

  const [firstFullDate] = FULL_DATE_FORMATS.flatMap(({ pattern, read }) =>
    [...normalized.matchAll(pattern)].map((match) => ({ index: match.index, ...read(match) })),
  )
    .filter(({ month, day }) => month && month <= 12 && day >= 1 && day <= 31)
    .sort((left, right) => left.index - right.index);
  if (PERIOD_BEFORE_DATE.test(normalized.slice(0, firstFullDate?.index))) {
    return null;
  }
  if (firstFullDate) {
    return toUtcDateOnly(firstFullDate.year, firstFullDate.month!, firstFullDate.day);
  }

  for (const [, name, year] of normalized.matchAll(
    /(?<!\S)([a-zäöüß]+)\.?\s+(\d{4}|\d{2})(?!\S)/gi,
  )) {
    const month = monthMap[name!.toLowerCase()];
    if (month) {
      return toUtcDateOnly(toFullYear(year!), month, 1);
    }
  }

  const isoPeriod = normalized.match(/^((?:19|20)\d{2})(?:-(\d{1,2}))?$/);
  return isoPeriod ? toUtcDateOnly(Number(isoPeriod[1]), Number(isoPeriod[2] ?? 1), 1) : null;
};

export const dateToIso = (value: Date | null | undefined): string | null =>
  value ? value.toISOString().slice(0, 10) : null;

const isoCurrencyCodes = new Set(Intl.supportedValuesOf("currency"));

// A letter before "$" makes it another currency: "CA$", "A$".
const CURRENCY_MENTION = /€|£|(?<![a-z])(?:us)?\$|(?<![a-z])(?:eur|euros?|usd|gbp|chf)(?![a-z])/i;

const CODE_BESIDE_NUMBER = /(?<![A-Za-z])[A-Z]{3}(?=\s?[-−]?\d)|(?<=\d[.,\-–]*\s?)[A-Z]{3}(?![A-Za-z])/g;

/** The currency of a code ("eur"), a symbol, or a text with an amount ("149,90 € inkl. MwSt."). */
export const normalizeCurrencyCode = (raw: string | null | undefined): string | null => {
  if (!raw?.trim()) {
    return null;
  }

  const key = raw.toLowerCase().replace(/[\d\s.,'’−-]/g, "");
  const code = key.toUpperCase();
  if (currencyAliases[key]) {
    return currencyAliases[key];
  }
  if (isoCurrencyCodes.has(code) || /^[a-z]{3}$/i.test(raw.trim())) {
    return code;
  }

  const mention = raw.match(CURRENCY_MENTION)?.[0].toLowerCase();
  if (mention) {
    return currencyAliases[mention] ?? null;
  }

  return raw.match(CODE_BESIDE_NUMBER)?.find((candidate) => isoCurrencyCodes.has(candidate)) ?? null;
};

// documents.amount is numeric(12, 2); a larger number would fail the whole processing job.
const MAX_AMOUNT = 9_999_999_999.99;

// "1.234" and "1,234,567": exactly three digits after every separator.
const GROUPED_INTEGER = /^-?[1-9]\d{0,2}([.,])\d{3}(?:\1\d{3})*$/;

export const normalizeAmountValue = (raw: string | null | undefined): number | null => {
  if (!raw?.trim()) {
    return null;
  }

  const compact = raw.replace(/[\s'’€$£]/g, "").replace("−", "-");
  const hasComma = compact.includes(",");
  const hasDot = compact.includes(".");
  let normalized = compact;

  if (GROUPED_INTEGER.test(compact)) {
    normalized = compact.replace(/[.,]/g, "");
  } else if (hasComma && hasDot) {
    normalized =
      compact.lastIndexOf(",") > compact.lastIndexOf(".")
        ? compact.replace(/\./g, "").replace(",", ".")
        : compact.replace(/,/g, "");
  } else if (hasComma) {
    normalized = compact.replace(",", ".");
  }

  const value = Number(normalized);
  return Math.abs(value) <= MAX_AMOUNT ? Number(value.toFixed(2)) : null;
};

export const computeConfidence = (values: {
  base: number;
  boosts?: number[];
  penalties?: number[];
}): number => {
  const boosts = values.boosts?.reduce((sum, value) => sum + value, 0) ?? 0;
  const penalties = values.penalties?.reduce((sum, value) => sum + value, 0) ?? 0;
  const confidence = values.base + boosts - penalties;
  return Math.max(0, Math.min(1, Number(confidence.toFixed(2))));
};

export const stripDiacritics = (value: string): string =>
  value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");

// slugify drops scripts it cannot transliterate (CJK, emoji), which would
// collapse every such name onto one empty slug — fall back to a hash of the
// normalized name instead.
export const slugWithFallback = (name: string, prefix: string): string => {
  const slug = slugify(name, {
    lower: true,
    strict: true,
    trim: true,
  }).slice(0, 255);

  if (slug) {
    return slug;
  }

  const normalized = name.trim().toLowerCase().replace(/\s+/g, " ");
  return `${prefix}-${createHash("sha256").update(normalized).digest("hex").slice(0, 16)}`;
};

// The single slug strategy for tags: every writer (processing pipeline,
// taxonomy CRUD, backfill migration 0020) must produce the same slug for the
// same name, or lookups create duplicate tag rows.
export const tagSlug = (name: string): string => slugWithFallback(name, "tag");

/**
 * A line that labels a value of the document and is therefore not its sender.
 * "DATEV" and "Verrechnungsstelle" are senders.
 */
export const DOCUMENT_LABEL =
  /\binvoice|(?<!ver)rechnung(?!s(?:stelle|zentrum|hof))|datum|\b(?:due ?)?dated?\b|fällig|\bamount|betrag/i;

export const normalizeCorrespondentName = (
  raw: string | null | undefined,
): string | null => {
  if (!raw?.trim()) {
    return null;
  }

  const normalized = stripDiacritics(raw)
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return normalized.length > 0 ? normalized.slice(0, 255) : null;
};
