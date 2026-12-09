"use client";

/**
 * useProposalTimeout — Paper Section 4:
 *
 * "AI-initiated proposals expire after 300 seconds if no decision is made
 * and are recorded as ignored. User-initiated proposals do not automatically expire."
 *
 * Mounted ONCE at the Layout level to avoid duplicate timers.
 */

import { useEffect } from "react";
import { useProposalStore } from "@/stores/proposalStore";
import { useDocumentStore } from "@/stores/documentStore";
import * as decision from "@/lib/decision";

const AI_EXPIRY_MS = 300_000; // 300 seconds per Paper Section 4

export function useProposalTimeout(): void {
  const proposals = useProposalStore((s) => s.proposals);

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];

    for (const [id, proposal] of Object.entries(proposals)) {
      // Only expire AI-initiated proposals; user-initiated proposals never auto-expire
      if (proposal.spec.provenance.source !== "system") continue;

      const surfacedAt = new Date(proposal.surfaced_at).getTime();
      const remaining = AI_EXPIRY_MS - (Date.now() - surfacedAt);
      const delay = Math.max(0, remaining);

      const timer = setTimeout(async () => {
        const current = useProposalStore.getState().proposals[id];
        if (!current) return;

        const docState = useDocumentStore.getState();
        const ctx = {
          activePaperId: docState.activePaperId ?? "",
          visibleSectionId: docState.visibleSectionId,
          scrollPosition: docState.scrollPosition,
        };
        await decision.expireAsIgnored(current.spec, current.surfaced_at, ctx);
      }, delay);

      timers.push(timer);
    }

    return () => timers.forEach(clearTimeout);
  }, [proposals]);
}
