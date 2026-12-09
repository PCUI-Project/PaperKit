"use client";

import { useState, useMemo, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useDocumentStore } from "@/stores/documentStore";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { updateCommittedWidget } from "@/app/actions/commitWidget";
import { cn } from "@/lib/utils";
import {
  DownloadIcon,
  PlusIcon,
  SearchIcon,
  TagIcon,
  Trash2Icon,
  MapPinIcon,
} from "lucide-react";
import type { MarginNotesConfig, MarginNoteEntry, WidgetSpec } from "@/schemas/widget";

interface MarginNoteColumnProps {
  spec: WidgetSpec;
  config: MarginNotesConfig;
  committed: boolean;
  headerActions?: ReactNode;
}

/**
 * Scenario S3 (Paper Table 1 & Appendix A.3): Persistent Margin Note System.
 * Renders as a layout-affecting column beside the PDF reading pane.
 * Supports paragraph-anchored notes, tagging, search, click-to-jump, and export.
 */
export function MarginNoteColumn({
  spec,
  config,
  committed,
  headerActions,
}: MarginNoteColumnProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [draftText, setDraftText] = useState("");
  const [draftTags, setDraftTags] = useState<string[]>(["key-claim"]);
  const [addingNote, setAddingNote] = useState(false);

  const document = useDocumentStore((s) => s.document);
  const visibleSectionId = useDocumentStore((s) => s.visibleSectionId);
  const visibleParagraphIds = useDocumentStore((s) => s.visibleParagraphIds);
  const currentPage = useDocumentStore((s) => s.currentPage);
  const requestScrollTo = useDocumentStore((s) => s.requestScrollTo);
  const updateWidget = useWorkspaceStore((s) => s.updateWidget);

  const filteredNotes = useMemo(() => {
    return config.notes.filter((note) => {
      const matchesTag = !activeTag || note.tags.includes(activeTag);
      const q = searchQuery.trim().toLowerCase();
      const matchesQuery =
        !q ||
        note.content.toLowerCase().includes(q) ||
        (note.section_title ?? "").toLowerCase().includes(q) ||
        note.tags.some((t) => t.toLowerCase().includes(q));
      return matchesTag && matchesQuery;
    });
  }, [config.notes, activeTag, searchQuery]);

  async function persistNotes(nextNotes: MarginNoteEntry[]) {
    if (!committed) return;
    const nextConfig: MarginNotesConfig = {
      ...config,
      notes: nextNotes,
    };
    const updatedSpec: WidgetSpec = {
      ...spec,
      components: [{ ...spec.components[0], config: nextConfig }],
    };
    updateWidget(updatedSpec);
    try {
      await updateCommittedWidget(updatedSpec);
    } catch (err) {
      console.error("[MarginNoteColumn] Failed to persist notes:", err);
    }
  }

  function handleAddNote() {
    if (!draftText.trim() || !committed) return;
    const paraOnCurrentPage = document?.paragraphs.find(
      (p) => p.bbox.page === currentPage
    );
    const para =
      paraOnCurrentPage ??
      (visibleParagraphIds[0]
        ? document?.paragraphs.find((p) => p.id === visibleParagraphIds[0])
        : undefined);
    const anchorParaId = para?.id ?? `page-${currentPage}`;
    const sec = para
      ? document?.sections.find((s) => s.id === para.section_id)
      : visibleSectionId
        ? document?.sections.find((s) => s.id === visibleSectionId)
        : null;

    const newNote: MarginNoteEntry = {
      id: crypto.randomUUID(),
      paragraph_id: anchorParaId,
      section_title: paraOnCurrentPage
        ? (sec?.title ?? `Page ${currentPage}`)
        : currentPage === 1
          ? "Title / Abstract"
          : (sec?.title ?? `Page ${currentPage}`),
      page: currentPage,
      content: draftText.trim(),
      tags: draftTags,
      created_at: new Date().toISOString(),
    };

    persistNotes([newNote, ...config.notes]);
    setDraftText("");
    setAddingNote(false);
  }

  function handleDeleteNote(noteId: string) {
    if (!committed) return;
    persistNotes(config.notes.filter((n) => n.id !== noteId));
  }

  function toggleDraftTag(tag: string) {
    setDraftTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  }

  function handleExportMarkdown() {
    const title = document?.title ?? "Paper";
    const lines = [
      `# Margin Notes — ${title}`,
      "",
      ...config.notes.map(
        (n) =>
          `## ${n.section_title ?? n.paragraph_id} (p.${n.page}) [${n.tags.join(", ")}]\n\n${n.content}\n`
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement("a");
    a.href = url;
    a.download = `margin-notes-${document?.paper_id ?? "session"}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-col h-full w-full bg-sidebar border-l border-border">
      {/* Header */}
      <div className="flex items-center gap-1.5 px-3 py-2 bg-muted/30 border-b border-border shrink-0">
        <span className="text-xs font-semibold uppercase tracking-wider text-foreground/75 truncate flex-1">
          {config.title}
        </span>
        <span className="text-[10px] font-mono text-muted-foreground">
          {config.notes.length}
        </span>
        {committed && config.exportable && (
          <button
            type="button"
            onClick={handleExportMarkdown}
            title="Export margin notes as Markdown"
            className="flex items-center justify-center w-5 h-5 rounded text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            <DownloadIcon size={11} />
          </button>
        )}
        {headerActions && (
          <div className="flex items-center gap-0.5 shrink-0">
            {headerActions}
          </div>
        )}
      </div>

      {/* Search & Tag Filters */}
      {config.searchable && (
        <div className="p-2 space-y-1.5 border-b border-border/60 shrink-0">
          <div className="relative">
            <SearchIcon
              size={11}
              className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search notes…"
              disabled={!committed}
              className="h-7 pl-6 text-xs"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              disabled={!committed}
              onClick={() => setActiveTag(null)}
              className={cn(
                "px-1.5 py-0.5 rounded text-[10px] border transition-colors",
                !activeTag
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-background text-muted-foreground border-border hover:text-foreground"
              )}
            >
              All
            </button>
            {config.available_tags.map((tag) => (
              <button
                key={tag}
                type="button"
                disabled={!committed}
                onClick={() => setActiveTag(activeTag === tag ? null : tag)}
                className={cn(
                  "px-1.5 py-0.5 rounded text-[10px] border transition-colors",
                  activeTag === tag
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background text-muted-foreground border-border hover:text-foreground"
                )}
              >
                #{tag}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Add Note Bar */}
      {committed && (
        <div className="px-2 pt-2 shrink-0">
          {!addingNote ? (
            <Button
              size="sm"
              variant="outline"
              className="w-full h-7 text-xs justify-start gap-1.5"
              onClick={() => setAddingNote(true)}
            >
              <PlusIcon size={12} />
              <span>Anchor note to p.{currentPage}</span>
            </Button>
          ) : (
            <div className="rounded-md border border-border bg-card p-2 space-y-2 shadow-xs">
              <textarea
                autoFocus
                rows={3}
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                placeholder="Write a paragraph-anchored margin note…"
                className="w-full text-xs bg-background border border-input rounded p-1.5 outline-none focus:border-ring resize-none"
              />
              <div className="flex flex-wrap gap-1">
                {config.available_tags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleDraftTag(tag)}
                    className={cn(
                      "px-1.5 py-0.5 rounded text-[9px] border transition-colors",
                      draftTags.includes(tag)
                        ? "bg-blue-50 border-blue-300 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
                        : "border-border text-muted-foreground"
                    )}
                  >
                    #{tag}
                  </button>
                ))}
              </div>
              <div className="flex justify-end gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 px-2 text-[11px]"
                  onClick={() => {
                    setAddingNote(false);
                    setDraftText("");
                  }}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  className="h-6 px-2 text-[11px]"
                  disabled={!draftText.trim()}
                  onClick={handleAddNote}
                >
                  Save note
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Notes list */}
      <ScrollArea className="flex-1 min-h-0">
        <div className="p-2 space-y-2">
          {filteredNotes.length === 0 ? (
            <p className="text-xs text-muted-foreground italic text-center py-6">
              {config.notes.length === 0
                ? "No margin notes yet."
                : "No notes match your filter."}
            </p>
          ) : (
            filteredNotes.map((note) => (
              <div
                key={note.id}
                className="rounded-md border border-border bg-card p-2.5 space-y-1.5 shadow-xs group"
              >
                <div className="flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      requestScrollTo({
                        paragraphId: note.paragraph_id,
                        page: note.page,
                      })
                    }
                    className="inline-flex items-center gap-1 text-[10px] font-medium text-primary hover:underline truncate"
                    title="Jump to anchored paragraph"
                  >
                    <MapPinIcon size={10} className="shrink-0" />
                    <span className="truncate">
                      {note.section_title ?? note.paragraph_id}
                    </span>
                    <span className="text-muted-foreground font-mono">
                      · p.{note.page}
                    </span>
                  </button>
                  {committed && (
                    <button
                      type="button"
                      onClick={() => handleDeleteNote(note.id)}
                      className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive transition-opacity"
                      title="Delete note"
                    >
                      <Trash2Icon size={11} />
                    </button>
                  )}
                </div>

                <p className="text-xs text-foreground/85 leading-relaxed whitespace-pre-wrap">
                  {note.content}
                </p>

                {note.tags.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 pt-0.5">
                    <TagIcon size={9} className="text-muted-foreground/60" />
                    {note.tags.map((tag) => (
                      <Badge
                        key={tag}
                        variant="secondary"
                        className="text-[9px] px-1 py-0 h-4"
                      >
                        {tag}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </ScrollArea>
    </div>
  );
}
