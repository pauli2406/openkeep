import { Inject, Injectable, Logger } from "@nestjs/common";
import type { ParseProvider } from "@openkeep/types";
import { stat } from "fs/promises";

import { AppConfigService } from "../common/config/app-config.service";
import { exec } from "./exec.util";
import type { DocumentParseInput, DocumentParseProvider } from "./provider.types";

interface ParseRegistryResult {
  parsed: Awaited<ReturnType<DocumentParseProvider["parse"]>>;
  fallbackUsed: boolean;
  fallbackProvider: ParseProvider | null;
}

@Injectable()
export class DocumentParseProviderRegistry {
  private readonly logger = new Logger(DocumentParseProviderRegistry.name);
  private readonly providers: Map<ParseProvider, DocumentParseProvider>;

  constructor(
    @Inject(AppConfigService) private readonly configService: AppConfigService,
    @Inject("LOCAL_PARSE_PROVIDER") localProvider: DocumentParseProvider,
    @Inject("GOOGLE_DOCUMENT_AI_ENTERPRISE_PROVIDER")
    googleEnterpriseProvider: DocumentParseProvider,
    @Inject("GOOGLE_GEMINI_LAYOUT_PROVIDER")
    googleGeminiLayoutProvider: DocumentParseProvider,
    @Inject("AMAZON_TEXTRACT_PROVIDER") amazonTextractProvider: DocumentParseProvider,
    @Inject("AZURE_DOCUMENT_INTELLIGENCE_PROVIDER")
    azureDocumentIntelligenceProvider: DocumentParseProvider,
    @Inject("MISTRAL_OCR_PROVIDER") mistralOcrProvider: DocumentParseProvider,
  ) {
    this.providers = new Map<ParseProvider, DocumentParseProvider>([
      [localProvider.provider, localProvider],
      [googleEnterpriseProvider.provider, googleEnterpriseProvider],
      [googleGeminiLayoutProvider.provider, googleGeminiLayoutProvider],
      [amazonTextractProvider.provider, amazonTextractProvider],
      [azureDocumentIntelligenceProvider.provider, azureDocumentIntelligenceProvider],
      [mistralOcrProvider.provider, mistralOcrProvider],
    ]);
  }

  getActiveProviderId(): ParseProvider {
    return this.configService.get("ACTIVE_PARSE_PROVIDER");
  }

  getFallbackProviderId(): ParseProvider | null {
    return this.configService.get("FALLBACK_PARSE_PROVIDER") ?? null;
  }

  async parseWithConfiguredProvider(
    input: DocumentParseInput,
    options?: {
      activeProviderId?: ParseProvider;
      fallbackProviderId?: ParseProvider | null;
    },
  ): Promise<ParseRegistryResult> {
    const activeProviderId = options?.activeProviderId ?? this.getActiveProviderId();
    const activeProvider = this.requireProvider(activeProviderId);
    const fallbackProviderId = options?.fallbackProviderId ?? this.getFallbackProviderId();

    try {
      return {
        parsed: await this.parse(activeProvider, input),
        fallbackUsed: false,
        fallbackProvider: null,
      };
    } catch (error) {
      if (!fallbackProviderId || fallbackProviderId === activeProvider.provider) {
        throw error;
      }

      const fallbackProvider = this.requireProvider(fallbackProviderId);
      return {
        parsed: await this.parse(fallbackProvider, input),
        fallbackUsed: true,
        fallbackProvider: fallbackProvider.provider,
      };
    }
  }

  private async parse(provider: DocumentParseProvider, input: DocumentParseInput) {
    if (provider.provider !== "local-ocr") {
      await this.assertWithinCloudLimits(provider.provider, input);
    }
    return provider.parse(input);
  }

  /** Cloud providers bill by page, so an oversized document must not reach them. */
  private async assertWithinCloudLimits(
    provider: ParseProvider,
    input: DocumentParseInput,
  ): Promise<void> {
    const maxBytes = this.configService.get("PARSE_PROVIDER_MAX_BYTES");
    const { size } = await stat(input.filePath);
    if (size > maxBytes) {
      throw new Error(
        `The file has ${size} bytes, more than the ${maxBytes} that PARSE_PROVIDER_MAX_BYTES allows for ${provider}`,
      );
    }

    if (input.mimeType !== "application/pdf") {
      return;
    }
    const maxPages = this.configService.get("PARSE_PROVIDER_MAX_PAGES");
    const pages = await this.countPdfPages(input.filePath);
    if (pages !== null && pages > maxPages) {
      throw new Error(
        `The document has ${pages} pages, more than the ${maxPages} that PARSE_PROVIDER_MAX_PAGES allows for ${provider}`,
      );
    }
  }

  private async countPdfPages(filePath: string): Promise<number | null> {
    try {
      const { stdout } = await exec("pdfinfo", [filePath]);
      const pages = stdout.match(/^Pages:\s+(\d+)/m)?.[1];
      return pages ? Number(pages) : null;
    } catch (error) {
      this.logger.warn(
        `PARSE_PROVIDER_MAX_PAGES was not checked, pdfinfo failed: ${error instanceof Error ? error.message : error}`,
      );
      return null;
    }
  }

  private requireProvider(providerId: ParseProvider): DocumentParseProvider {
    const provider = this.providers.get(providerId);
    if (!provider) {
      throw new Error(`Unknown parse provider: ${providerId}`);
    }

    return provider;
  }
}
