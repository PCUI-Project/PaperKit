"use client";

import { useState } from "react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarRail,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  FocusIcon,
  FlaskConicalIcon,
  DownloadIcon,
  SlidersHorizontal,
} from "lucide-react";
import { useProposalStore } from "@/stores/proposalStore";
import { useMetricsStore, type StudyCondition } from "@/stores/metricsStore";
import { PreferencePanelContent } from "@/components/shell/PreferencePanel";
import { cn } from "@/lib/utils";
import type { PaperListItem } from "@/app/actions/getDocument";

interface LibrarySidebarProps {
  papers: PaperListItem[];
  activePaperId: string | null;
  onSelectPaper: (paperId: string) => void;
  onExport?: () => void;
  isExporting?: boolean;
}

const STUDY_CONDITIONS: Array<{
  id: StudyCondition;
  label: string;
  desc: string;
}> = [
  {
    id: "paperkit",
    label: "C3: PaperKit (PCUI)",
    desc: "Ghost proposals with accept / reject / refine before commit",
  },
  {
    id: "auto-genui",
    label: "C2: Auto-GenUI",
    desc: "Direct auto-application with post-hoc undo & delete",
  },
  {
    id: "chat-pdf",
    label: "C1: Chat-PDF",
    desc: "Conversational text chat with fixed reading interface",
  },
];

export function LibrarySidebar({
  papers,
  activePaperId,
  onSelectPaper,
  onExport,
  isExporting = false,
}: LibrarySidebarProps) {
  const focusMode = useProposalStore((s) => s.focusMode);
  const focusQueueCount = useProposalStore((s) => s.focusQueue.length);
  const setFocusMode = useProposalStore((s) => s.setFocusMode);
  const trackFocusModeActivation = useMetricsStore(
    (s) => s.trackFocusModeActivation
  );

  const studyModeActive = useMetricsStore((s) => s.studyModeActive);
  const studyCondition = useMetricsStore((s) => s.studyCondition);
  const participantId = useMetricsStore((s) => s.participantId);
  const setStudyMode = useMetricsStore((s) => s.setStudyMode);
  const setStudyCondition = useMetricsStore((s) => s.setStudyCondition);
  const setParticipantId = useMetricsStore((s) => s.setParticipantId);

  const [studyDialogOpen, setStudyDialogOpen] = useState(false);
  const [idInput, setIdInput] = useState("");
  const [selectedCondition, setSelectedCondition] =
    useState<StudyCondition>("paperkit");
  const [prefDialogOpen, setPrefDialogOpen] = useState(false);

  function handleFocusToggle() {
    if (!focusMode) trackFocusModeActivation();
    setFocusMode(!focusMode);
  }

  function handleStudyToggle() {
    if (studyModeActive) {
      setStudyMode(false);
      setParticipantId(null);
    } else {
      setIdInput("");
      setSelectedCondition(studyCondition);
      setStudyDialogOpen(true);
    }
  }

  function handleStudyActivate() {
    const pid = idInput.trim() || `P-${Date.now()}`;
    setParticipantId(pid);
    setStudyCondition(selectedCondition);
    setStudyMode(true);
    setStudyDialogOpen(false);
  }

  return (
    <>
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-sidebar-foreground/70 group-data-[collapsible=icon]:hidden">
              Library
            </span>
            <SidebarTrigger />
          </div>
        </SidebarHeader>

        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                {papers.length === 0 && (
                  <li className="text-xs text-muted-foreground italic px-2 py-1 group-data-[collapsible=icon]:hidden">
                    No papers found in data/papers/.
                  </li>
                )}
                {papers.map((paper) => (
                  <SidebarMenuItem key={paper.id}>
                    <SidebarMenuButton
                      isActive={activePaperId === paper.id}
                      tooltip={paper.title}
                      onClick={() => onSelectPaper(paper.id)}
                      className="h-auto py-1.5"
                    >
                      <span className="flex size-4 shrink-0 items-center justify-center rounded bg-sidebar-accent text-[10px] font-semibold uppercase text-sidebar-accent-foreground">
                        {paper.title.charAt(0)}
                      </span>
                      <div className="flex flex-col gap-0 min-w-0">
                        <span className="truncate font-medium leading-tight">
                          {paper.title}
                        </span>
                        <span className="truncate text-xs text-muted-foreground">
                          {paper.authors.join(", ")}
                        </span>
                      </div>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                tooltip={
                  focusMode
                    ? `Exit focus mode (${focusQueueCount} queued)`
                    : "Enter focus mode (queue AI proposals)"
                }
                onClick={handleFocusToggle}
                isActive={focusMode}
                className={
                  focusMode
                    ? "text-amber-800 bg-amber-100 hover:bg-amber-200 dark:bg-amber-900/30 dark:text-amber-300"
                    : undefined
                }
              >
                <div className="relative flex items-center">
                  <FocusIcon size={16} />
                  {focusMode && focusQueueCount > 0 && (
                    <Badge className="absolute -top-2 -right-2 h-4 min-w-4 px-1 text-[9px] bg-amber-500 text-white border-0">
                      {focusQueueCount}
                    </Badge>
                  )}
                </div>
                <span>Focus</span>
              </SidebarMenuButton>
            </SidebarMenuItem>

            <SidebarMenuItem>
              <SidebarMenuButton
                tooltip={
                  studyModeActive
                    ? `Study active — ${participantId} (${studyCondition}). Click to exit.`
                    : "Enter study mode"
                }
                onClick={handleStudyToggle}
                isActive={studyModeActive}
                className={
                  studyModeActive
                    ? "text-purple-800 bg-purple-100 hover:bg-purple-200 dark:bg-purple-900/30 dark:text-purple-300"
                    : undefined
                }
              >
                <FlaskConicalIcon size={16} />
                <span className="truncate max-w-24">
                  {studyModeActive ? participantId : "Study"}
                </span>
              </SidebarMenuButton>
            </SidebarMenuItem>

            <SidebarMenuItem>
              <SidebarMenuButton
                tooltip="Export workspace & decision log as JSON"
                disabled={!onExport || isExporting}
                onClick={onExport}
              >
                <DownloadIcon size={16} />
                <span>{isExporting ? "Exporting…" : "Export"}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>

            <SidebarMenuItem>
              <SidebarMenuButton
                tooltip="Preference model & decision stats"
                onClick={() => setPrefDialogOpen(true)}
              >
                <SlidersHorizontal size={16} />
                <span>Preferences</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>

        <SidebarRail />
      </Sidebar>

      {/* Study mode dialog (Paper Section 5.2 conditions) */}
      <Dialog open={studyDialogOpen} onOpenChange={setStudyDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Enter study mode</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Tag exported logs with a participant ID and optionally select an
            experimental condition from Study 2.
          </p>
          <div className="space-y-3">
            <Input
              value={idInput}
              onChange={(e) => setIdInput(e.target.value)}
              placeholder="Participant ID (e.g. P01)"
              onKeyDown={(e) => {
                if (e.key === "Enter") handleStudyActivate();
              }}
              autoFocus
            />

            <div className="space-y-1.5">
              <div className="text-xs font-medium text-muted-foreground">
                Condition
              </div>
              {STUDY_CONDITIONS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCondition(c.id)}
                  className={cn(
                    "w-full text-left rounded-md border px-2.5 py-2 transition-colors",
                    selectedCondition === c.id
                      ? "border-primary bg-primary/5"
                      : "border-border hover:bg-muted/50"
                  )}
                >
                  <div className="text-xs font-semibold text-foreground">
                    {c.label}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {c.desc}
                  </div>
                </button>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setStudyDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button size="sm" onClick={handleStudyActivate}>
              Start session
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Preference model dialog */}
      <Dialog open={prefDialogOpen} onOpenChange={setPrefDialogOpen}>
        <DialogContent className="w-lg">
          <DialogHeader>
            <DialogTitle>Preference Model</DialogTitle>
          </DialogHeader>
          <ScrollArea className="max-h-[60vh] pr-3">
            <PreferencePanelContent />
          </ScrollArea>
        </DialogContent>
      </Dialog>
    </>
  );
}
