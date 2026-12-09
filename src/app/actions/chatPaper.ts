"use server";

import { generatePlainText, isLLMConfigured } from "@/lib/model";
import {
  loadDocumentsByIds,
  buildDocumentPromptContext,
} from "@/lib/dataResolver";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

/**
 * Study 2 Condition C1 (Chat-PDF baseline):
 * Conversational text responses grounded in the open paper(s),
 * with no structured widget generation and a fixed reading interface.
 */
export async function chatWithPaper(
  question: string,
  opts: {
    activePaperId: string;
    openPaperIds?: string[];
    visibleSectionId?: string | null;
    history?: ChatMessage[];
  }
): Promise<{ reply: string }> {
  if (!isLLMConfigured()) {
    throw new Error(
      "LLM is not configured. Copy .env.example to .env.local and set LLM_PROVIDER plus your API key."
    );
  }

  const openDocs = loadDocumentsByIds(
    Array.from(new Set([opts.activePaperId, ...(opts.openPaperIds ?? [])]))
  );

  const contextBlocks = openDocs.map((d) =>
    buildDocumentPromptContext(d, null, opts.visibleSectionId, 5000)
  );

  const historyText = (opts.history ?? [])
    .slice(-6)
    .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
    .join("\n");

  const reply = await generatePlainText({
    system:
      "You are a helpful academic paper reading assistant (Chat-PDF). Answer the user's question accurately in concise prose grounded strictly in the provided paper content.",
    prompt: `${contextBlocks.join("\n\n---\n\n")}\n\n${historyText ? `Conversation so far:\n${historyText}\n\n` : ""}USER QUESTION: ${question}`,
    maxRetries: 1,
  });

  return { reply };
}
