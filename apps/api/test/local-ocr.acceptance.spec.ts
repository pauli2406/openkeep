import { mkdtemp, rm, writeFile } from "fs/promises";
import { join } from "path";
import { tmpdir } from "os";

import { exec } from "../src/processing/exec.util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { LocalOcrProvider } from "../src/processing/local-ocr.provider";

const shouldRun = process.env.RUN_OCR_ACCEPTANCE === "1";

describe.skipIf(!shouldRun)("LocalOcrProvider acceptance", () => {
  const provider = new LocalOcrProvider({
    get(key: string) {
      const values = {
        OCR_LANGUAGES: "deu+eng",
        OCR_EMPTY_TEXT_THRESHOLD: 20,
      } as const;
      return values[key as keyof typeof values];
    },
  } as never);

  let directory = "";

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), "openkeep-ocr-acceptance-"));
  });

  afterAll(async () => {
    if (directory) {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("extracts searchable text from scanned PDFs", async () => {
    const imagePath = join(directory, "invoice-page.png");
    const pdfPath = join(directory, "invoice.pdf");

    await createAnnotatedImage(
      imagePath,
      "Invoice Number: PDF-123\nInvoice Date: 2025-01-10\nAmount Due: EUR 42,50",
    );
    await runImagemagick([imagePath, pdfPath]);

    const result = await provider.parse({
      filePath: pdfPath,
      filename: "invoice.pdf",
      mimeType: "application/pdf",
    });

    expect(result.text).toContain("Invoice");
    expect(result.pages.length).toBeGreaterThan(0);
    expect(result.searchablePdfPath).toBeTruthy();
  });

  it("reads every page of a PDF that mixes digital, scanned and blank pages", async () => {
    const digitalPath = join(directory, "digital.pdf");
    const imagePath = join(directory, "mixed-scan.png");
    const scanPath = join(directory, "mixed-scan.pdf");
    const mixedPath = join(directory, "mixed.pdf");

    await createDigitalPdf(digitalPath, [
      [
        [60, 780, "Musterwerke GmbH"],
        [60, 540, "Gesamtbetrag"],
        [480, 540, "1234,56 EUR"],
      ],
      [[60, 780, "Second digital page"]],
      [],
    ]);
    await createAnnotatedImage(imagePath, "Invoice Number: SCAN-3\nAmount Due: EUR 42,50");
    await runImagemagick([imagePath, "-density", "150", scanPath]);
    await exec("pdfunite", [digitalPath, scanPath, digitalPath, mixedPath]);

    const result = await provider.parse({
      filePath: mixedPath,
      filename: "mixed.pdf",
      mimeType: "application/pdf",
    });

    const pageTexts = result.pages.map((page) => page.lines.map((line) => line.text).join("\n"));
    expect(result.pages.map((page) => page.pageNumber)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(pageTexts[0]).toBe("Musterwerke GmbH\nGesamtbetrag 1234,56 EUR");
    expect(pageTexts[1]).toBe("Second digital page");
    expect(pageTexts[2]).toBe("");
    expect(pageTexts[3]).toContain("SCAN-3");
    expect(pageTexts[4]).toBe(pageTexts[0]);
    expect(pageTexts[5]).toBe(pageTexts[1]);
    expect(result.text).not.toContain("OCR skipped");
    expect(result.searchablePdfPath).toBeTruthy();
  });

  it("reads separate text blocks of an image as separate lines", async () => {
    const imagePath = join(directory, "blocks.png");
    await createAnnotatedImage(imagePath, "Sender Street 12\nSender Town");
    await runImagemagick([
      imagePath, "-fill", "black", "-gravity", "NorthWest", "-pointsize", "36",
      "-annotate", "+80+900", "Invoice for roof repair\nThank you for the order",
      imagePath,
    ]);

    const result = await provider.parse({
      filePath: imagePath,
      filename: "blocks.png",
      mimeType: "image/png",
    });

    const lines = result.pages[0]!.lines;
    expect(lines.map((line) => line.text)).toEqual([
      "Sender Street 12",
      "Sender Town",
      "Invoice for roof repair",
      "Thank you for the order",
    ]);
    expect(lines.map((line) => line.lineIndex)).toEqual([0, 1, 2, 3]);
    expect(Math.max(...lines.map((line) => line.boundingBox!.height))).toBeLessThan(60);
  });

  it("handles multi-page TIFF normalization", async () => {
    const pageOne = join(directory, "tiff-page-1.png");
    const pageTwo = join(directory, "tiff-page-2.png");
    const tiffPath = join(directory, "multipage.tiff");

    await createAnnotatedImage(pageOne, "Invoice Number: TIFF-1\nAmount Due: EUR 10,00");
    await createAnnotatedImage(pageTwo, "Invoice Number: TIFF-2\nDue Date: 2025-02-15");
    await runImagemagick([pageOne, pageTwo, tiffPath]);

    const result = await provider.parse({
      filePath: tiffPath,
      filename: "multipage.tiff",
      mimeType: "image/tiff",
    });

    expect(result.pages.length).toBeGreaterThanOrEqual(2);
    expect(result.parseStrategy).toBe("tiff-to-png");
  });

  it("handles HEIC normalization", async () => {
    const imagePath = join(directory, "heic-source.png");
    const heicPath = join(directory, "phone.heic");

    await createAnnotatedImage(imagePath, "Invoice Number: HEIC-1\nAmount Due: USD 19.99");
    await runImagemagick([imagePath, heicPath]);

    const result = await provider.parse({
      filePath: heicPath,
      filename: "phone.heic",
      mimeType: "image/heic",
    });

    expect(result.pages.length).toBeGreaterThan(0);
    expect(result.parseStrategy).toBe("heif-to-png");
  });
});

const createDigitalPdf = async (
  outputPath: string,
  pages: Array<Array<[x: number, y: number, text: string]>>,
) => {
  const sourcePath = `${outputPath}.ps`;
  const body = pages.map(
    (texts) =>
      `${texts.map(([x, y, text]) => `${x} ${y} moveto (${text}) show`).join("\n")}\nshowpage`,
  );
  await writeFile(sourcePath, `%!PS\n/Helvetica 12 selectfont\n${body.join("\n")}\n`);
  await exec("gs", ["-q", "-dBATCH", "-dNOPAUSE", "-sPAPERSIZE=a4", "-sDEVICE=pdfwrite", "-o", outputPath, sourcePath]);
};

const createAnnotatedImage = async (outputPath: string, text: string) => {
  await runImagemagick([
    "-size",
    "1240x1754",
    "xc:white",
    "-fill",
    "black",
    "-gravity",
    "NorthWest",
    "-pointsize",
    "36",
    "-annotate",
    "+80+120",
    text,
    outputPath,
  ]);
};

const runImagemagick = async (args: string[]) => {
  try {
    await exec("magick", args);
  } catch {
    await exec("convert", args);
  }
};
