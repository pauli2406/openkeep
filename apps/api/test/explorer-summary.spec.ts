import { afterEach, describe, expect, it, vi } from "vitest";

import { ExplorerService } from "../src/explorer/explorer.service";
import { LlmService } from "../src/processing/llm.service";

const refreshSummaryWith = async (config: Record<string, unknown>) => {
  const requests: string[] = [];
  vi.stubGlobal("fetch", async (url: string | URL) => {
    requests.push(new URL(url).host);
    return Response.json({ choices: [{ message: { content: "A telecom provider." } }] });
  });
  const saved: Array<Record<string, unknown>> = [];
  const database = {
    db: {
      select: () => ({
        from: () => ({ where: () => ({ limit: async () => [{ id: "c1", name: "Telekom" }] }) }),
      }),
      update: () => ({
        set: (values: Record<string, unknown>) => {
          saved.push(values);
          return { where: async () => undefined };
        },
      }),
    },
    pool: { query: async () => ({ rows: [{ title: "Bill", excerpt: "" }] }) },
  };
  const llmService = new LlmService({ get: (key: string) => config[key] } as never);
  const explorer = new ExplorerService(database as never, {} as never, llmService, {} as never);
  await explorer.refreshCorrespondentSummary("c1");
  return { requests, saved };
};

describe("correspondent summaries", () => {
  afterEach(() => vi.unstubAllGlobals());

  const mistral = { MISTRAL_API_KEY: "key", MISTRAL_API_BASE_URL: "https://mistral.example" };

  it("work with Mistral as the only provider", async () => {
    const { requests, saved } = await refreshSummaryWith(mistral);
    expect(requests).toEqual(["mistral.example"]);
    expect(saved).toMatchObject([{ summary: "A telecom provider." }]);
  });

  it("go to ACTIVE_CHAT_PROVIDER, not to another configured provider", async () => {
    const { requests } = await refreshSummaryWith({
      ...mistral,
      OPENAI_API_KEY: "key",
      ACTIVE_CHAT_PROVIDER: "mistral",
    });
    expect(requests).toEqual(["mistral.example"]);
  });
});
