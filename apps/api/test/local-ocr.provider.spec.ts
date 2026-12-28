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

// Real output of tesseract 5.5 for a generated letter, shortened to a few words.
// The second paragraph of block 3 was added by hand.
const TESSERACT_TSV = [
  "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext",
  "1\t1\t0\t0\t0\t0\t0\t0\t1240\t1754\t-1\t",
  "2\t1\t1\t0\t0\t0\t102\t128\t987\t28\t-1\t",
  "3\t1\t1\t1\t0\t0\t102\t128\t987\t28\t-1\t",
  "4\t1\t1\t1\t1\t0\t102\t128\t987\t28\t-1\t",
  "5\t1\t1\t1\t1\t1\t102\t128\t169\t22\t91.940201\tMusterwerke",
  "5\t1\t1\t1\t1\t2\t283\t128\t82\t22\t96.144630\tGmbH",
  "2\t1\t2\t0\t0\t0\t100\t163\t989\t607\t-1\t",
  "3\t1\t2\t1\t0\t0\t100\t163\t989\t603\t-1\t",
  "4\t1\t2\t1\t1\t0\t102\t163\t934\t28\t-1\t",
  "5\t1\t2\t1\t1\t1\t102\t163\t159\t28\t92.239624\tBeispielweg",
  "5\t1\t2\t1\t1\t2\t274\t163\t20\t26\t96.710556\t1,",
  "4\t1\t2\t1\t2\t0\t100\t678\t964\t28\t-1\t",
  "5\t1\t2\t1\t2\t1\t100\t678\t111\t28\t96.355591\tWartung",
  "5\t1\t2\t1\t2\t2\t223\t678\t215\t28\t96.386681\tHeizungsanlage",
  "4\t1\t2\t1\t3\t0\t102\t734\t987\t36\t-1\t",
  "2\t1\t3\t0\t0\t0\t100\t878\t710\t63\t-1\t",
  "3\t1\t3\t1\t0\t0\t100\t878\t710\t63\t-1\t",
  "4\t1\t3\t1\t1\t0\t102\t878\t708\t28\t-1\t",
  "5\t1\t3\t1\t1\t1\t102\t878\t56\t22\t96.548462\tBitte",
  "5\t1\t3\t1\t1\t2\t170\t878\t152\t22\t95.578239\tüberweisen",
  "4\t1\t3\t1\t2\t0\t100\t913\t392\t28\t-1\t",
  "5\t1\t3\t1\t2\t1\t100\t913\t82\t22\t95.989792\tVielen",
  "5\t1\t3\t1\t2\t2\t194\t913\t69\t22\t96.907654\tDank",
  "3\t1\t3\t2\t0\t0\t102\t990\t90\t22\t-1\t",
  "4\t1\t3\t2\t1\t0\t102\t990\t90\t22\t-1\t",
  "5\t1\t3\t2\t1\t1\t102\t990\t90\t22\t95.1\tMusterfrau",
].join("\n");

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

  it("keeps lines of different tesseract blocks apart", async () => {
    mockTools({ tesseract: () => TESSERACT_TSV });

    const result = await createProvider().parse({
      filePath: "letter.png",
      filename: "letter.png",
      mimeType: "image/png",
    });

    const line = (lineIndex: number, text: string, x: number, y: number, width: number, height: number) => ({
      lineIndex,
      text,
      boundingBox: { x, y, width, height },
    });
    expect(result.pages[0]?.lines).toEqual([
      line(0, "Musterwerke GmbH", 102, 128, 263, 22),
      line(1, "Beispielweg 1,", 102, 163, 192, 28),
      line(2, "Wartung Heizungsanlage", 100, 678, 338, 28),
      line(3, "Bitte überweisen", 102, 878, 220, 22),
      line(4, "Vielen Dank", 100, 913, 163, 22),
      line(5, "Musterfrau", 102, 990, 90, 22),
    ]);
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
