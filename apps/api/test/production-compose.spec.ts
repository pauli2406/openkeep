import { readFileSync } from "fs";
import { resolve } from "path";

import { AppEnvSchema } from "@openkeep/config";
import { describe, expect, it } from "vitest";

const compose = readFileSync(resolve(__dirname, "../../../docker-compose.prod.yml"), "utf8");
const appEnvironment = compose.slice(compose.indexOf("x-app-env:"), compose.indexOf("\nservices:"));

/** What a container receives when the operator sets nothing but the required secrets. */
const defaults = Object.fromEntries(
  [...appEnvironment.matchAll(/^ {2}([A-Z_]+): (.*)$/gm)].map(([, name, value]) => [
    name,
    value
      .replace(/^"(.*)"$/, "$1")
      .replace(/\$\{[A-Z_]+:-([^}]*)\}/g, "$1")
      .replace(/\$\{OWNER_EMAIL:\?[^}]*\}/, "owner@example.com")
      .replace(/\$\{[A-Z_]+:\?[^}]*\}/g, "x".repeat(32)),
  ]),
);

describe("docker-compose.prod.yml", () => {
  // The file has no env_file: a variable it does not list never reaches the app.
  it("passes every setting of deadlines, email, and two-factor login to the containers", () => {
    const settings = Object.keys(AppEnvSchema.shape).filter((name) =>
      /^(SMTP|IMAP|EMAIL|DEADLINE|TOTP)_|^(ARCHIVE_TIMEZONE|PUBLIC_URL)$/.test(name),
    );
    expect(settings).toContain("IMAP_HOST");
    for (const name of settings) {
      expect(appEnvironment).toMatch(new RegExp(`^ {2}${name}: \\$\\{${name}:-`, "m"));
    }
  });

  it("starts with valid defaults and leaves both email channels off", () => {
    const config = AppEnvSchema.parse(defaults);
    expect(config).toMatchObject({ EMAIL_INGEST_CRON: "*/5 * * * *", IMAP_PORT: 993 });
    expect(config.SMTP_HOST).toBeUndefined();
    expect(config.IMAP_HOST).toBeUndefined();
  });
});
