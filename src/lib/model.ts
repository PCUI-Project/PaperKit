import { anthropic } from "@ai-sdk/anthropic";
import { google } from "@ai-sdk/google";
import { generateText, Output, type LanguageModel } from "ai";
import { z } from "zod";
import {
  LLM_CONFIG,
  getActiveProvider,
  getActiveModelId,
  getActiveApiKey,
  getActiveBaseURL,
  type LLMProvider,
} from "@/config/llm.config";

export {
  LLM_CONFIG,
  getActiveProvider,
  getActiveModelId,
  type LLMProvider,
};

/**
 * Instantiate an AI SDK LanguageModel (for Gemini / Anthropic).
 */
export function getLLM(): LanguageModel {
  const provider = getActiveProvider();
  const modelId = getActiveModelId(provider);

  switch (provider) {
    case "gemini":
      return google(modelId);
    case "anthropic":
      return anthropic(modelId);
    default:
      throw new Error(
        `Provider "${provider}" uses openai-compatible transport; call generateStructured() or generatePlainText().`
      );
  }
}

export function isLLMConfigured(): boolean {
  try {
    const provider = getActiveProvider();
    const key = getActiveApiKey(provider);
    return key.length > 10 && !key.includes("...") && key !== "your-api-key-here";
  } catch {
    return false;
  }
}

/**
 * OpenAI reasoning / GPT-5 series models reject non-default `temperature` params.
 */
function supportsTemperature(modelId: string): boolean {
  return !/^(gpt-5|o1|o3|o4)/i.test(modelId.trim());
}

/**
 * OpenAI-compatible Chat Completions call (OpenAI GPT-5 Structured Outputs, DeepSeek, etc.)
 */
async function callOpenAICompatible(params: {
  provider: LLMProvider;
  system: string;
  prompt: string;
  jsonMode: boolean;
  jsonSchema?: Record<string, unknown>;
  schemaName?: string;
}): Promise<string> {
  const apiKey = getActiveApiKey(params.provider);
  const baseURL = getActiveBaseURL(params.provider);
  const model = getActiveModelId(params.provider);

  if (!apiKey || !baseURL) {
    throw new Error(`Missing API key or baseURL for provider "${params.provider}"`);
  }

  const buildResponseFormat = (useJsonSchema: boolean) => {
    if (!params.jsonMode) return undefined;
    if (useJsonSchema && params.provider === "openai" && params.jsonSchema) {
      return {
        type: "json_schema" as const,
        json_schema: {
          name: params.schemaName ?? "paperkit_structured_output",
          strict: false,
          schema: params.jsonSchema,
        },
      };
    }
    return { type: "json_object" as const };
  };

  const sendRequest = async (useJsonSchema: boolean) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), LLM_CONFIG.timeoutMs);
    const responseFormat = buildResponseFormat(useJsonSchema);

    try {
      const res = await fetch(`${baseURL.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          ...(supportsTemperature(model) ? { temperature: LLM_CONFIG.temperature } : {}),
          ...(responseFormat ? { response_format: responseFormat } : {}),
          messages: [
            { role: "system", content: params.system },
            { role: "user", content: params.prompt },
          ],
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => res.statusText);
        return { ok: false as const, status: res.status, errText };
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error(`${params.provider} returned empty content`);
      }
      return { ok: true as const, content };
    } finally {
      clearTimeout(timeout);
    }
  };

  const preferSchema = Boolean(params.provider === "openai" && params.jsonSchema);
  let result = await sendRequest(preferSchema);

  // Graceful fallback to json_object if a custom OpenAI-compatible endpoint rejects json_schema
  if (!result.ok && preferSchema && result.status === 400) {
    result = await sendRequest(false);
  }

  if (!result.ok) {
    throw new Error(
      `${params.provider} HTTP ${result.status}: ${result.errText.slice(0, 240)}`
    );
  }

  return result.content;
}

/**
 * Unified plain-text generation across all configured providers (e.g. Chat-PDF).
 */
export async function generatePlainText(params: {
  system: string;
  prompt: string;
  maxRetries?: number;
}): Promise<string> {
  const provider = getActiveProvider();
  const cfg = LLM_CONFIG.providers[provider];

  if (cfg.transport === "openai-compatible") {
    return callOpenAICompatible({
      provider,
      system: params.system,
      prompt: params.prompt,
      jsonMode: false,
    });
  }

  const result = await generateText({
    model: getLLM(),
    system: params.system,
    prompt: params.prompt,
    temperature: LLM_CONFIG.temperature,
    maxRetries: params.maxRetries ?? 1,
  });
  return result.text;
}

/**
 * Unified structured JSON generation with strict Zod validation across all providers:
 * - OpenAI (GPT-5): native Structured Outputs (`response_format.type = "json_schema"`) derived via Zod v4 `z.toJSONSchema` + Zod validation retry loop.
 * - DeepSeek: JSON mode via `/chat/completions` + schema hint + Zod retry loop.
 * - Gemini / Anthropic: Vercel AI SDK `Output.object()` + Zod parse.
 */
export async function generateStructured<T extends z.ZodTypeAny>(params: {
  schema: T;
  system: string;
  prompt: string;
  schemaHint?: string;
  schemaName?: string;
  maxRetries?: number;
}): Promise<z.infer<T>> {
  const provider = getActiveProvider();
  const cfg = LLM_CONFIG.providers[provider];
  const retries = params.maxRetries ?? LLM_CONFIG.maxRetries;

  if (cfg.transport === "ai-sdk") {
    const result = await generateText({
      model: getLLM(),
      output: Output.object({ schema: params.schema }),
      system: params.system,
      prompt: params.prompt,
      temperature: LLM_CONFIG.temperature,
      maxRetries: retries,
    });
    return params.schema.parse(result.output);
  }

  let jsonSchema: Record<string, unknown> | undefined;
  if (provider === "openai") {
    try {
      jsonSchema = z.toJSONSchema(params.schema, {
        unrepresentable: "any",
      }) as Record<string, unknown>;
    } catch {
      jsonSchema = undefined;
    }
  }

  const jsonSystem = `${params.system}

IMPORTANT OUTPUT FORMAT:
Return ONLY a single valid JSON object (no markdown fences, no prose outside the JSON).${
    params.schemaHint ? `\n\nRequired JSON structure:\n${params.schemaHint}` : ""
  }`;

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const prompt =
        attempt === 0
          ? params.prompt
          : `${params.prompt}\n\nPrevious JSON failed Zod validation: ${
              lastError instanceof Error ? lastError.message.slice(0, 400) : String(lastError)
            }. Fix every validation issue and return ONLY a valid JSON object.`;

      const text = await callOpenAICompatible({
        provider,
        system: jsonSystem,
        prompt,
        jsonMode: true,
        jsonSchema,
        schemaName: params.schemaName,
      });

      const raw = extractJsonObject(text);
      const parsedJson = JSON.parse(raw);
      return params.schema.parse(parsedJson);
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError;
}

function extractJsonObject(text: string): string {
  const trimmed = text.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start !== -1 && end !== -1 && end > start) {
    return candidate.slice(start, end + 1);
  }
  return candidate;
}
