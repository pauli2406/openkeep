import { mkdtemp, rm, writeFile } from "fs/promises";
import { join } from "path";
import { tmpdir } from "os";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { exec } from "../src/processing/exec.util";
import { LocalOcrProvider } from "../src/processing/local-ocr.provider";

vi.mock("../src/processing/exec.util", () => ({ exec: vi.fn() }));

const createProvider = () =>
  new LocalOcrProvider({
    get(key: string) {
      const values = {
        OCR_LANGUAGES: "deu+eng",
        OCR_EMPTY_TEXT_THRESHOLD: 20,
      } as const;
      return values[key as keyof typeof values];
    },
  } as never);

const pdfInput = {
  filePath: "document.pdf",
  filename: "document.pdf",
  mimeType: "application/pdf",
};

const execMock = vi.mocked(exec);

const mockTools = (tools: Record<string, (args: string[]) => Promise<string> | string>) => {
  execMock.mockImplementation(async (command, args) => {
    const tool = tools[command];
    if (!tool) {
      throw new Error(`${command} is not installed`);
    }
    return { stdout: await tool(args), stderr: "" };
  });
};

const mockOcrmypdf = (sidecar: string) => async (args: string[]) => {
  await writeFile(args[args.indexOf("--sidecar") + 1]!, sidecar, "utf8");
  return "";
};

describe("LocalOcrProvider", () => {
  beforeEach(() => {
    execMock.mockReset();
  });

  it("takes the pages ocrmypdf skipped from the text of the PDF itself", async () => {
    mockTools({
      ocrmypdf: mockOcrmypdf(
        "[OCR skipped on page(s) 1-2]\fScanned page three\n\f\f[OCR skipped on page(s) 5]",
      ),
      pdftotext: () =>
        [
          "Musterwerke GmbH\n\n\n\nGesamtbetrag            1234,56 EUR\n",
          "Digital page two\n",
          "",
          "",
          "  Digital page five\n",
          "",
        ].join("\f"),
    });

    const result = await createProvider().parse(pdfInput);

    expect(result.pages.map((page) => [page.pageNumber, page.lines.map((line) => line.text)])).toEqual([
      [1, ["Musterwerke GmbH", "Gesamtbetrag 1234,56 EUR"]],
      [2, ["Digital page two"]],
      [3, ["Scanned page three"]],
      [4, []],
      [5, ["Digital page five"]],
    ]);
    expect(result.text).not.toContain("OCR skipped");
    expect(result.text.split("\f")).toHaveLength(5);
  });

  it("does not count the placeholder as text when a PDF has no usable text", async () => {
    mockTools({
      ocrmypdf: mockOcrmypdf("[OCR skipped on page(s) 1]"),
      pdftotext: () => " \n\f",
      pdftoppm: async (args) => {
        await writeFile(`${args.at(-1)}-1.png`, "");
        return "";
      },
      tesseract: () => "",
    });

    const result = await createProvider().parse(pdfInput);

    expect(result.parseStrategy).toBe("pdf-rasterized");
    expect(result.text).toBe("");
  });

  it("reads text fixtures directly when a text file is uploaded", async () => {
    const provider = createProvider();
    const directory = await mkdtemp(join(tmpdir(), "openkeep-ocr-"));
    const filePath = join(directory, "sample.txt");

    await writeFile(
      filePath,
      "Invoice Number: TXT-123\nAmount Due: EUR 42,50\nDue Date: 15.04.2025\n",
      "utf8",
    );

    const result = await provider.parse({
      filePath,
      filename: "sample.txt",
      mimeType: "text/plain",
    });

    expect(result.text).toContain("Invoice Number");
    expect(result.pages).toHaveLength(1);
    expect(result.pages[0]?.lines).toHaveLength(3);
    expect(result.reviewReasons).toEqual([]);
    expect(result.parseStrategy).toBe("plain-text");
    expect(result.provider).toBe("local-ocr");

    await rm(directory, { recursive: true, force: true });
  });
});
