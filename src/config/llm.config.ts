/**
 * Dedicated LLM Model Configuration for PaperKit.
 *
 * Configure your provider and model either here or via `.env.local`
 * (`LLM_PROVIDER`, `LLM_MODEL`, and the corresponding API key).
 * No API keys or models are bundled with this repository.
 */

export type LLMProvider = "openai" | "deepseek" | "anthropic" | "gemini";

export interface ProviderConfig {
  /** Environment variable holding the API key */
  apiKeyEnv: string;
  /** Default model identifier when `LLM_MODEL` is omitted */
  defaultModel: string;
  /** API base URL (for OpenAI-compatible providers) */
  baseURL?: string;
  /** Transport mode */
  transport: "openai-compatible" | "ai-sdk";
}

export const LLM_CONFIG = {
  /**
   * Optional default provider when `LLM_PROVIDER` is not set in `.env.local`.
   * Leave empty to require explicit configuration in `.env.local`.
   */
  defaultProvider: "" as LLMProvider | "",

  /**
   * Generation parameters shared across PCUI stages.
   */
  temperature: 0.2,
  maxRetries: 2,
  timeoutMs: 30_000,

  /**
   * Supported providers. Override any model ID via `LLM_MODEL` in `.env.local`.
   */
  providers: {
    openai: {
      apiKeyEnv: "OPENAI_API_KEY",
      defaultModel: "gpt-5",
      baseURL: "https://api.openai.com/v1",
      transport: "openai-compatible",
    },
    deepseek: {
      apiKeyEnv: "DEEPSEEK_API_KEY",
      defaultModel: "deepseek-chat",
      baseURL: "https://api.deepseek.com/v1",
      transport: "openai-compatible",
    },
    anthropic: {
      apiKeyEnv: "ANTHROPIC_API_KEY",
      defaultModel: "claude-sonnet-4-5",
      transport: "ai-sdk",
    },
    gemini: {
      apiKeyEnv: "GOOGLE_GENERATIVE_AI_API_KEY",
      defaultModel: "gemini-2.5-flash",
      transport: "ai-sdk",
    },
  } satisfies Record<LLMProvider, ProviderConfig>,
} as const;

export function getActiveProvider(): LLMProvider {
  const raw = (process.env.LLM_PROVIDER ?? LLM_CONFIG.defaultProvider)
    .trim()
    .toLowerCase();
  if (
    raw === "openai" ||
    raw === "deepseek" ||
    raw === "anthropic" ||
    raw === "gemini"
  ) {
    return raw;
  }
  throw new Error(
    `LLM_PROVIDER is not configured (got "${raw}"). Set LLM_PROVIDER in .env.local to one of: openai, deepseek, anthropic, gemini.`
  );
}

export function getActiveModelId(
  provider: LLMProvider = getActiveProvider()
): string {
  return (
    process.env.LLM_MODEL?.trim() || LLM_CONFIG.providers[provider].defaultModel
  );
}

export function getActiveApiKey(
  provider: LLMProvider = getActiveProvider()
): string {
  const envName = LLM_CONFIG.providers[provider].apiKeyEnv;
  return process.env[envName]?.trim() ?? "";
}

export function getActiveBaseURL(
  provider: LLMProvider = getActiveProvider()
): string | undefined {
  if (provider === "deepseek") {
    return (
      process.env.DEEPSEEK_BASE_URL?.trim() ||
      LLM_CONFIG.providers.deepseek.baseURL
    );
  }
  if (provider === "openai") {
    return (
      process.env.OPENAI_BASE_URL?.trim() || LLM_CONFIG.providers.openai.baseURL
    );
  }
  return undefined;
}
