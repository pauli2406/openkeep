import { describe, expect, it, vi } from "vitest";

import { CorrespondentResolutionService } from "../src/processing/correspondent-resolution.service";

const createService = (llmService: object = { getAvailableProviderInfos: () => [] }) =>
  new CorrespondentResolutionService(
    {
      db: {
        select: vi.fn(),
        insert: vi.fn(),
        transaction: vi.fn(),
      },
    } as any,
    llmService as any,
  );

const buildInput = (lines: string[]) => ({
  documentId: "11111111-1111-1111-1111-111111111111",
  title: "Test document",
  mimeType: "application/pdf",
  parsed: {
    provider: "local-ocr" as const,
    parseStrategy: "fixture",
    text: `${lines.join("\n")}\n`,
    language: "de",
    tables: [],
    keyValues: [],
    chunkHints: [],
    warnings: [],
    providerMetadata: {},
    reviewReasons: [],
    pages: [
      {
        pageNumber: 1,
        width: null,
        height: null,
        lines: lines.map((text, lineIndex) => ({
          lineIndex,
          text,
          boundingBox: { x: 0, y: lineIndex * 10, width: text.length * 6, height: 10 },
        })),
        blocks: [],
      },
    ],
  },
});

const buildDeterministicResult = (correspondentName: string | null) => ({
  title: "Test document",
  summary: null,
  language: "de",
  issueDate: null,
  dueDate: null,
  expiryDate: null,
  amount: null,
  currency: null,
  referenceNumber: null,
  holderName: null,
  issuingAuthority: null,
  correspondentName,
  documentTypeName: "Letter",
  tags: [],
  confidence: 0.7,
  reviewReasons: [],
  metadata: {
    reviewEvidence: {
      documentClass: "generic",
      requiredFields: [],
      missingFields: [],
      extracted: {
        correspondent: Boolean(correspondentName),
        issueDate: false,
        dueDate: false,
        amount: false,
        currency: false,
        referenceNumber: false,
        expiryDate: false,
        holderName: false,
        issuingAuthority: false,
      },
      activeReasons: [],
      confidence: 0.7,
    },
  },
});

describe("CorrespondentResolutionService", () => {
  it("strips an address suffix from a correspondent line", () => {
    const service = createService();
    expect(
      (service as any).cleanDisplayName(
        "In Praxi - WHU Alumni Association : Burgplatz 1 - 56179 Vallendar : Germany",
      ),
    ).toBe("In Praxi - WHU Alumni Association");
  });

  it("blocks long uppercase document headlines", () => {
    const service = createService();
    expect(
      (service as any).blockedReasonForCandidate(
        "INFORMATIONEN ÜBER DIE BESCHAFFENHEIT DES TRINKWASSERS",
      ),
    ).toBe("headline");
  });

  it("blocks phone-like fragments", () => {
    const service = createService();
    expect((service as any).blockedReasonForCandidate("-0680 8167")).toBe("phone_like");
  });

  it("trims slogan suffixes from acronym-based correspondent names", () => {
    const service = createService();
    expect((service as any).cleanDisplayName("ABC Einfach fuer alle da")).toBe("ABC");
  });

  it("resolves an exact canonical correspondent", async () => {
    const service = createService();
    (service as any).findCandidateCorrespondents = vi.fn().mockResolvedValue([
      {
        id: "c1",
        name: "ABC",
        normalizedName: "abc",
        reason: "exact",
        score: 1,
      },
    ]);

    const result = await service.resolve(
      buildInput(["ABC", "Mitgliederservice"]),
      buildDeterministicResult("ABC"),
    );

    expect(result.correspondentName).toBe("ABC");
    expect(result.metadata.matchStrategy).toBe("exact");
  });

  it("resolves an alias candidate to the canonical correspondent", async () => {
    const service = createService();
    (service as any).findCandidateCorrespondents = vi.fn().mockResolvedValue([
      {
        id: "c1",
        name: "ABC",
        normalizedName: "abc",
        reason: "alias",
        score: 0.98,
      },
    ]);

    const result = await service.resolve(
      buildInput(["IABC", "Einfach fuer alle da"]),
      buildDeterministicResult("IABC"),
    );

    expect(result.correspondentName).toBe("ABC");
    expect(result.metadata.matchStrategy).toBe("alias");
  });

  it("accepts a strong fuzzy candidate", async () => {
    const service = createService();
    (service as any).findCandidateCorrespondents = vi.fn().mockResolvedValue([
      {
        id: "c1",
        name: "Gothaer",
        normalizedName: "gothaer",
        reason: "fuzzy",
        score: 0.91,
      },
    ]);

    const result = await service.resolve(
      buildInput(["Gothaer Versicherung"]),
      buildDeterministicResult("Gothaer Versicherung"),
    );

    expect(result.correspondentName).toBe("Gothaer");
    expect(result.metadata.matchStrategy).toBe("fuzzy");
  });

  it("sends ambiguous candidate matches to review", async () => {
    const service = createService();
    (service as any).findCandidateCorrespondents = vi.fn().mockResolvedValue([
      {
        id: "c1",
        name: "City Water",
        normalizedName: "city water",
        reason: "fuzzy",
        score: 0.71,
      },
    ]);
    (service as any).resolveWithLlm = vi.fn().mockResolvedValue({
      rawName: "City Water Customer Account",
      cleanDisplayName: "City Water",
      confidence: 0.58,
      evidenceLines: ["City Water Customer Account"],
      isLikelyOrganizationOrPerson: true,
      shouldCreateNew: false,
      selectedCandidateId: "c1",
    });
    (service as any).getProviders = vi.fn(() => [
      {
        provider: "openai",
        model: "gpt-test",
      },
    ]);

    const result = await service.resolve(
      buildInput(["City Water Customer Account", "INFORMATIONEN UEBER DIE BESCHAFFENHEIT DES TRINKWASSERS"]),
      buildDeterministicResult("City Water Customer Account"),
    );

    expect(result.correspondentName).toBeNull();
    expect(result.metadata.matchStrategy).toBe("review");
  });

  it("sends low-confidence llm new-name proposals to review", async () => {
    const service = createService();
    (service as any).findCandidateCorrespondents = vi.fn().mockResolvedValue([]);
    (service as any).resolveWithLlm = vi.fn().mockResolvedValue({
      rawName: "Barmenia Gothaer",
      cleanDisplayName: "Barmenia Gothaer",
      confidence: 0.52,
      evidenceLines: ["Barmenia Gothaer"],
      isLikelyOrganizationOrPerson: true,
      shouldCreateNew: true,
      selectedCandidateId: null,
    });
    (service as any).getProviders = vi.fn(() => [
      {
        provider: "openai",
        model: "gpt-test",
      },
    ]);

    const result = await service.resolve(
      buildInput(["Barmenia", "Gothaer"]),
      buildDeterministicResult("Barmenia Gothaer"),
    );

    expect(result.correspondentName).toBeNull();
    expect(result.metadata.matchStrategy).toBe("review");
  });

  it("prefers the invoice issuer over the recipient", async () => {
    const service = createService();
    (service as any).findCandidateCorrespondents = vi.fn().mockResolvedValue([]);
    (service as any).resolveWithLlm = vi.fn().mockResolvedValue({
      rawName: "Marcel Pochert",
      cleanDisplayName: "Marcel Pochert",
      confidence: 0.91,
      evidenceLines: ["Marcel Pochert", "Zahlungsempfaenger", "MVZ Medizinisches Labor Nord MLN GmbH"],
      isLikelyOrganizationOrPerson: true,
      shouldCreateNew: true,
      selectedCandidateId: null,
    });
    (service as any).getProviders = vi.fn(() => [
      {
        provider: "openai",
        model: "gpt-test",
      },
    ]);

    const result = await service.resolve(
      buildInput([
        "MEDIZINISCHES LABOR NORD",
        "Rechnung",
        "Herr",
        "Marcel Pochert",
        "Zahlungsempfaenger:",
        "MVZ Medizinisches Labor Nord MLN GmbH",
      ]),
      {
        ...buildDeterministicResult("Marcel Pochert"),
        documentTypeName: "Invoice",
        metadata: {
          reviewEvidence: {
            documentClass: "invoice",
            requiredFields: ["correspondent"],
            missingFields: [],
            extracted: {
              correspondent: true,
              issueDate: false,
              dueDate: false,
              amount: false,
              currency: false,
              referenceNumber: false,
              expiryDate: false,
              holderName: false,
              issuingAuthority: false,
            },
            activeReasons: [],
            confidence: 0.9,
          },
        },
      },
    );

    expect(result.correspondentName).toBe("MVZ Medizinisches Labor Nord MLN GmbH");
    expect(result.metadata.matchStrategy).toBe("new");
  });

  it.each([
    "Telekom Deutschland GmbH",
    "Vodafone Deutschland",
    "3M",
    "3M Deutschland GmbH",
    "1&1 Telecom GmbH",
    "1&1 Internet",
    "DATEV eG",
    "ADAC Service GmbH",
    "24 Stunden Pflege Muster GmbH",
    "Privatärztliche Verrechnungsstelle Musterland",
    "Gesamtverband Muster e.V.",
    "Gesamtschule Musterstadt",
    "Raiffeisen Service eG",
    "Muster Service SE",
    "Muster GmbH & Co. KG",
  ])("accepts the company name %j", (name) => {
    expect((createService() as any).blockedReasonForCandidate(name)).toBeNull();
  });

  it.each([
    ["Germany", "address_or_contact"],
    ["Musterstadt, Deutschland", "address_or_contact"],
    ["Hauptstraße 12a", "address_or_contact"],
    ["Hauptstr. 12, Muster GmbH", "address_or_contact"],
    ["Muster GmbH, Musterweg 5, 12345 Musterstadt", "address_or_contact"],
    ["Am Markt 12a", "address_or_contact"],
    ["Am Markt 12B", "address_or_contact"],
    ["12 Main Street", "address_or_contact"],
    ["Seite 1 von 2", "address_or_contact"],
    ["Tel. 0123 456", "address_or_contact"],
    ["Kundenbetreuung Hotline", "address_or_contact"],
    ["Rechnungsdatum", "document_metadata"],
    ["Rechnung Muster GmbH", "document_metadata"],
    ["Invoice Date", "document_metadata"],
    ["Gesamtbetrag", "document_metadata"],
    ["Gesamtpreis", "document_metadata"],
    ["Gesamtkosten netto", "document_metadata"],
    ["IBAN", "document_metadata"],
  ])("still blocks %j", (line, reason) => {
    expect((createService() as any).blockedReasonForCandidate(line)).toBe(reason);
  });

  it("keeps an existing correspondent whose name looks like an address", async () => {
    const service = createService();
    (service as any).findCandidateCorrespondents = vi.fn().mockResolvedValue([
      { id: "c1", name: "7 Tage Markt", normalizedName: "7 tage markt", reason: "exact", score: 1 },
    ]);
    (service as any).getProviders = vi.fn(() => [{ provider: "openai", model: "gpt-test" }]);
    (service as any).resolveWithLlm = vi.fn().mockResolvedValue({
      rawName: "7 Tage Markt",
      cleanDisplayName: "7 Tage Markt",
      confidence: 0.95,
      evidenceLines: ["7 Tage Markt"],
      isLikelyOrganizationOrPerson: true,
      shouldCreateNew: false,
      selectedCandidateId: "c1",
    });

    const result = await service.resolve(buildInput(["7 Tage Markt"]), buildDeterministicResult(null));

    expect(result.correspondentName).toBe("7 Tage Markt");
    expect(result.metadata.matchStrategy).toBe("exact");
  });

  it.each([
    ["ing", "springer verlag", false],
    ["ing", "ingenieurbuero muster", false],
    ["ing", "ing diba", true],
    ["gothaer versicherung", "gothaer", true],
    ["muster bank ag", "bank ag", true],
  ])("compares %j with %j by whole words", (left, right, strong) => {
    const score = (createService() as any).similarityScore(left, right);
    expect(score >= 0.9).toBe(strong);
  });

  it("asks the LLM through the shared client, which limits and retries the request", async () => {
    const completeWithFallback = vi.fn().mockResolvedValue({
      text: JSON.stringify({
        rawName: "Stadtwerke Musterstadt",
        cleanDisplayName: "Stadtwerke Musterstadt",
        confidence: 0.9,
        shouldCreateNew: true,
      }),
      provider: "mistral",
      model: "mistral-test",
    });
    const service = createService({
      getAvailableProviderInfos: () => [{ provider: "mistral", model: "mistral-test" }],
      completeWithFallback,
    });
    (service as any).findCandidateCorrespondents = vi.fn().mockResolvedValue([]);

    const result = await service.resolve(
      buildInput(["Stadtwerke Musterstadt"]),
      buildDeterministicResult(null),
    );

    expect(completeWithFallback).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ temperature: 0, jsonMode: true }),
      ["mistral"],
    );
    expect(result.correspondentName).toBe("Stadtwerke Musterstadt");
    expect(result.metadata.provider).toBe("mistral");
  });

  it("falls back to the next provider when the first cannot resolve", async () => {
    const service = createService();
    const attempts: string[] = [];
    (service as any).getProviders = vi.fn(() => [
      { provider: "mistral", model: "mistral-small-latest" },
      { provider: "openai", model: "gpt-test" },
    ]);
    (service as any).findCandidateCorrespondents = vi.fn().mockResolvedValue([]);
    (service as any).resolveWithLlm = vi.fn(async (provider: { provider: string }) => {
      attempts.push(provider.provider);
      // The pinned provider is unreachable (a thrown fetch/JSON error, not just
      // an empty result); the next one answers.
      if (provider.provider === "mistral") {
        throw new Error("getaddrinfo ENOTFOUND api.mistral.invalid");
      }
      return provider.provider === "openai"
        ? {
            rawName: "Stadtwerke Musterstadt",
            cleanDisplayName: "Stadtwerke Musterstadt",
            confidence: 0.9,
            evidenceLines: ["Stadtwerke Musterstadt"],
            isLikelyOrganizationOrPerson: true,
            shouldCreateNew: true,
            selectedCandidateId: null,
          }
        : null;
    });

    const result = await service.resolve(
      buildInput(["Stadtwerke Musterstadt", "Rechnung Nr. 4711"]),
      { correspondentName: null } as any,
    );

    expect(attempts).toEqual(["mistral", "openai"]);
    expect(result.metadata.provider).toBe("openai");
  });

});
