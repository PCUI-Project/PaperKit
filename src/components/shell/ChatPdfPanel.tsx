"use client";

import { useState, useTransition } from "react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useDocumentStore } from "@/stores/documentStore";
import { chatWithPaper, type ChatMessage } from "@/app/actions/chatPaper";

/**
 * Study 2 Condition C1 (Chat-PDF baseline):
 * Plain conversational chat over the active paper with a fixed reading interface.
 */
export function ChatPdfPanel() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isPending, startTransition] = useTransition();

  const activePaperId = useDocumentStore((s) => s.activePaperId);
  const openPapers = useDocumentStore((s) => s.openPapers);
  const visibleSectionId = useDocumentStore((s) => s.visibleSectionId);

  function handleSend() {
    const q = input.trim();
    if (!q || !activePaperId) return;
    setInput("");
    const nextHistory: ChatMessage[] = [...messages, { role: "user", content: q }];
    setMessages(nextHistory);

    startTransition(async () => {
      try {
        const res = await chatWithPaper(q, {
          activePaperId,
          openPaperIds: Object.keys(openPapers),
          visibleSectionId,
          history: nextHistory,
        });
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: res.reply },
        ]);
      } catch {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: "Could not answer right now. Please try again." },
        ]);
      }
    });
  }

  return (
    <div className="flex flex-col h-full">
      <ScrollArea className="flex-1 min-h-0 px-3 py-2">
        <div className="space-y-3">
          {messages.length === 0 && (
            <p className="text-xs text-muted-foreground italic py-2">
              Chat-PDF Study Baseline (C1). Ask questions about the paper to receive
              conversational text answers.
            </p>
          )}
          {messages.map((m, i) => (
            <div
              key={i}
              className={
                m.role === "user"
                  ? "ml-6 rounded-md bg-primary text-primary-foreground px-2.5 py-2 text-xs"
                  : "mr-4 rounded-md border border-border bg-card px-2.5 py-2 text-xs text-foreground/90 whitespace-pre-wrap leading-relaxed"
              }
            >
              {m.content}
            </div>
          ))}
          {isPending && (
            <p className="text-xs text-muted-foreground animate-pulse">
              Thinking…
            </p>
          )}
        </div>
      </ScrollArea>

      <div className="shrink-0 border-t border-border flex gap-2 p-2">
        <Input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSend();
            }
          }}
          disabled={!activePaperId || isPending}
          placeholder="Ask about the paper…"
          className="flex-1"
        />
        <Button
          size="sm"
          disabled={!activePaperId || isPending || !input.trim()}
          onClick={handleSend}
        >
          Send
        </Button>
      </div>
    </div>
  );
}
