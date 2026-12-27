import { readFileSync } from "fs";
import { join } from "path";

const SRC = join(__dirname, "..");
const I18N = join(SRC, "i18n.tsx");

/**
 * Read from the source rather than the module, deliberately: a duplicated key in
 * an object literal is silently dropped, so the parsed value can never show it.
 * Both duplicate keys that slipped through during the redesign were caught by
 * the compiler only because the table is `as const`; this catches them in a
 * table that is not.
 */
function localeBlocks() {
  const source = readFileSync(I18N, "utf8");
  const blocks: Record<string, string[]> = {};
  for (const locale of ["en", "de"] as const) {
    const start = source.indexOf(`  ${locale}: {`);
    expect(start).toBeGreaterThan(-1);
    const end = source.indexOf("\n  },", start);
    const body = source.slice(start, end);
    blocks[locale] = Array.from(body.matchAll(/^\s{4}"([^"]+)":/gm)).map((match) => match[1]);
  }
  return blocks as { en: string[]; de: string[] };
}

describe("the string table", () => {
  const { en, de } = localeBlocks();

  it("has the same keys in both locales", () => {
    const missingInGerman = en.filter((key) => !de.includes(key));
    const missingInEnglish = de.filter((key) => !en.includes(key));
    expect({ missingInGerman, missingInEnglish }).toEqual({
      missingInGerman: [],
      missingInEnglish: [],
    });
  });

  it("has no empty translation", () => {
    const source = readFileSync(I18N, "utf8");
    expect(Array.from(source.matchAll(/^\s{4}"([^"]+)":\s*"",?$/gm)).map((m) => m[1])).toEqual([]);
  });
});
