import { mkdtemp, rm, truncate, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { DocumentParseProviderRegistry } from "../src/processing/document-parse.registry";
import { exec } from "../src/processing/exec.util";

vi.mock("../src/processing/exec.util", () => ({ exec: vi.fn() }));

const setPageCount = (pages: number) =>
  vi.mocked(exec).mockResolvedValue({ stdout: `Title: Muster\nPages:          ${pages}\n`, stderr: "" });

const createRegistry = (config: Record<string, unknown> = {}) => {
  const provider = (id: string) => ({
    provider: id,
    parse: vi.fn(async () => ({ provider: id })),
  });
  const local = provider("local-ocr");
  const mistral = provider("mistral-ocr");
  const azure = provider("azure-ai-document-intelligence");
  const google = provider("google-document-ai-enterprise-ocr");
  const values: Record<string, unknown> = {
    ACTIVE_PARSE_PROVIDER: "mistral-ocr",
    PARSE_PROVIDER_MAX_PAGES: 10,
    PARSE_PROVIDER_MAX_BYTES: 100,
    ...config,
  };
  const registry = new DocumentParseProviderRegistry(
    { get: (key: string) => values[key] } as never,
    local as never,
    google as never,
    provider("google-document-ai-gemini-layout-parser") as never,
    provider("amazon-textract") as never,
    azure as never,
    mistral as never,
  );
  return { registry, local, mistral, azure, google };
};

describe("DocumentParseProviderRegistry limits", () => {
  let folder = "";
  const input = (name: string, mimeType = "application/pdf") => ({
    filePath: join(folder, name),
    filename: name,
    mimeType,
  });

  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), "openkeep-parse-"));
    await writeFile(join(folder, "small.pdf"), "x".repeat(100));
    await writeFile(join(folder, "large.pdf"), "x".repeat(101));
  });

  afterAll(() => rm(folder, { recursive: true, force: true }));

  beforeEach(() => {
    setPageCount(10);
  });

  it("sends a document within the limits to the cloud provider", async () => {
    const { registry, mistral } = createRegistry();

    await registry.parseWithConfiguredProvider(input("small.pdf"));

    expect(mistral.parse).toHaveBeenCalledOnce();
  });

  it("does not send a document with too many pages", async () => {
    setPageCount(11);
    const { registry, mistral } = createRegistry();

    await expect(registry.parseWithConfiguredProvider(input("small.pdf"))).rejects.toThrow(
      /11 pages.*PARSE_PROVIDER_MAX_PAGES/,
    );
    expect(mistral.parse).not.toHaveBeenCalled();
  });

  it("does not send a file that is too large", async () => {
    const { registry, mistral } = createRegistry();

    await expect(
      registry.parseWithConfiguredProvider(input("large.pdf", "image/png")),
    ).rejects.toThrow(/PARSE_PROVIDER_MAX_BYTES/);
    expect(mistral.parse).not.toHaveBeenCalled();
  });

  it("hands an oversized document to the local fallback, which has no limit", async () => {
    setPageCount(11);
    const { registry, local, mistral } = createRegistry({ FALLBACK_PARSE_PROVIDER: "local-ocr" });

    const result = await registry.parseWithConfiguredProvider(input("large.pdf"));

    expect(result.fallbackUsed).toBe(true);
    expect(local.parse).toHaveBeenCalledOnce();
    expect(mistral.parse).not.toHaveBeenCalled();
  });

  describe("without configured limits", () => {
    const unset = { PARSE_PROVIDER_MAX_PAGES: undefined, PARSE_PROVIDER_MAX_BYTES: undefined };

    it.each([
      ["mistral", "mistral-ocr", 1000],
      ["azure", "azure-ai-document-intelligence", 2000],
      ["google", "google-document-ai-enterprise-ocr", 30],
    ] as const)("applies the page limit of %s", async (name, id, maxPages) => {
      const created = createRegistry({ ...unset, ACTIVE_PARSE_PROVIDER: id });

      setPageCount(maxPages);
      await created.registry.parseWithConfiguredProvider(input("small.pdf"));
      setPageCount(maxPages + 1);
      await expect(
        created.registry.parseWithConfiguredProvider(input("small.pdf")),
      ).rejects.toThrow(`more than the ${maxPages} `);

      expect(created[name].parse).toHaveBeenCalledOnce();
    });

    it("applies the size limit of the provider", async () => {
      await writeFile(join(folder, "huge.pdf"), "");
      await truncate(join(folder, "huge.pdf"), 50 * 1024 * 1024 + 1);
      const mistral = createRegistry(unset);
      const azure = createRegistry({
        ...unset,
        ACTIVE_PARSE_PROVIDER: "azure-ai-document-intelligence",
      });

      await expect(
        mistral.registry.parseWithConfiguredProvider(input("huge.pdf")),
      ).rejects.toThrow(/PARSE_PROVIDER_MAX_BYTES/);
      await azure.registry.parseWithConfiguredProvider(input("huge.pdf"));

      expect(azure.azure.parse).toHaveBeenCalledOnce();
    });
  });

  it("still sends a PDF whose pages cannot be counted", async () => {
    vi.mocked(exec).mockRejectedValue(new Error("spawn pdfinfo ENOENT"));
    const { registry, mistral } = createRegistry();

    await registry.parseWithConfiguredProvider(input("small.pdf"));

    expect(mistral.parse).toHaveBeenCalledOnce();
  });
});
