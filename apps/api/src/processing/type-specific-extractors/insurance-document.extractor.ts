import { AMOUNT_PATTERN } from "../amount.util";
import { getDocumentTypeDefinition } from "../document-intelligence.registry";
import { normalizeAmountValue } from "../normalization.util";
import type { TypeSpecificExtractor } from "./types";

const definition = getDocumentTypeDefinition("insurance_document");

export const insuranceDocumentExtractor: TypeSpecificExtractor = {
  documentType: "insurance_document",
  promptFocus:
    "Extract insurer identity, issue date, due date, policy reference, expiration, and the current monthly or yearly premium only when the document explicitly states an active premium. Do not treat yearly totals, tax certificates, employer subsidy certificates, or aggregate payments as the current premium.",
  extractFields: (input, helpers) => ({
    issueDate: helpers.findDateByLabels(input, definition.issueDateLabels ?? []),
    dueDate: helpers.findDateByLabels(input, definition.dueDateLabels ?? []),
    expiryDate: helpers.findDateByLabels(input, definition.expiryDateLabels ?? []),
    amount: helpers.findAmount(input),
    currency: helpers.findCurrency(input),
    referenceNumber: helpers.findReferenceNumber(input, definition.referenceNumberLabels ?? []),
    correspondentName: helpers.findCorrespondentCandidate(input),
  }),
  refineFields: (input, fields) => {
    const text = input.parsed.text;
    const premium = readInsurancePremiumFromText(text);
    const containsOnlyTotals = containsInsuranceTotalsWithoutActivePremium(text);

    if (premium) {
      return {
        ...fields,
        amount: premium.amount,
        currency: premium.currency,
        premiumAmount: premium.amount,
        premiumCurrency: premium.currency,
        premiumPeriod: premium.period,
      };
    }

    if (containsOnlyTotals) {
      return {
        ...fields,
        amount: null,
        currency: null,
      };
    }

    return fields;
  },
};

type Premium = { amount: number; currency: string };

// "statt bisher 41,20 EUR nun 45,30 EUR": the replaced premium is not the active one.
const NEW_AMOUNT = String.raw`(?<!\b(?:statt|bisher\w*|zuvor)[:\s]+)(${AMOUNT_PATTERN})`;

const premiumPattern = (label: string): RegExp =>
  new RegExp(String.raw`(?:${label}).*?${NEW_AMOUNT}\s*(EUR|€)`, "i");

const MONTHLY_PREMIUM_PATTERNS = [
  premiumPattern(
    String.raw`gesamtmonatsbeitrag|monatsbeitrag(?:\s+f(?:ü|ue)r\s+den\s+gesamten\s+vertrag)?|neuer beitrag ab`,
  ),
  premiumPattern(
    String.raw`monatliche(?:n)?\s+beitr(?:a|ä)ge|monatlicher\s+beitrag|h(?:ö|oe)he der monatlichen beitr(?:a|ä)ge`,
  ),
  // A dated monthly premium counts without a currency.
  new RegExp(
    String.raw`(?:gesamtmonatsbeitrag|monatsbeitrag\s+f(?:ü|ue)r\s+den\s+gesamten\s+vertrag)\s+ab\s+\d{2}\.\d{2}\.\d{2,4}.*?${NEW_AMOUNT}(?:\s*(EUR|€))?`,
    "i",
  ),
];

const YEARLY_PREMIUM_PATTERNS = [
  premiumPattern(
    String.raw`jahresbeitrag|gesamtjahresbeitrag|j(?:ä|ae)hrlicher\s+beitrag|yearly premium|annual premium`,
  ),
];

function readPremium(text: string, patterns: RegExp[]): Premium | null {
  const normalized = text.replace(/\u00a0/g, " ");
  for (const pattern of patterns) {
    const amount = normalizeAmountValue(normalized.match(pattern)?.[1]);
    if (amount !== null) {
      return { amount, currency: "EUR" };
    }
  }
  return null;
}

export const readMonthlyPremium = (text: string): Premium | null =>
  readPremium(text, MONTHLY_PREMIUM_PATTERNS);

function readInsurancePremiumFromText(
  text: string,
): (Premium & { period: "monthly" | "yearly" }) | null {
  const monthly = readMonthlyPremium(text);
  if (monthly) {
    return { ...monthly, period: "monthly" };
  }

  const yearly = readPremium(text, YEARLY_PREMIUM_PATTERNS);
  return yearly && { ...yearly, period: "yearly" };
}

function containsInsuranceTotalsWithoutActivePremium(text: string): boolean {
  const normalized = text.toLowerCase();
  const hasTotalSignals = /(gesamtbeitrag in\s+20\d{2}|arbeitgeberzuschuss|vorsorgebeitrag|steuer|elstam)/i.test(normalized);
  const hasActivePremiumSignals = /(gesamtmonatsbeitrag|monatsbeitrag f(?:ü|ue)r den gesamten vertrag|ihr neuer beitrag ab|neuer beitrag ab)/i.test(
    normalized,
  );
  return hasTotalSignals && !hasActivePremiumSignals;
}
