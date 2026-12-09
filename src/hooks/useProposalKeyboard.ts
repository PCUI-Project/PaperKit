"use client";

/**
 * useProposalKeyboard — Accessible keyboard navigation for PCUI proposals
 * (Paper Section 7.5: accessible alternatives for inspecting and deciding on
 * proposed changes without relying solely on visual pointer clicks).
 *
 * Shortcuts (when no text input/textarea is focused):
 *   Cmd/Ctrl + K : Focus the natural-language InputBar
 *   A            : Accept focused pending proposal
 *   X            : Reject / dismiss focused pending proposal
 *   D            : Defer focused pending proposal for later review
 *   [ / ]        : Cycle focus between pending proposals
 *   F            : Toggle Focus Mode
 */

import { useEffect } from "react";
import { useProposalStore } from "@/stores/proposalStore";
import { useDocumentStore } from "@/stores/documentStore";
import { useMetricsStore } from "@/stores/metricsStore";
import * as decision from "@/lib/decision";

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

export function useProposalKeyboard(): void {
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      // Cmd/Ctrl + K always focuses the natural-language InputBar
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        const input = document.querySelector<HTMLInputElement>(
          "[data-paperkit-input]"
        );
        input?.focus();
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey || isEditableTarget(e.target)) {
        return;
      }

      const key = e.key.toLowerCase();
      const propState = useProposalStore.getState();
      const ids = Object.keys(propState.proposals);

      if (key === "f") {
        e.preventDefault();
        if (!propState.focusMode) {
          useMetricsStore.getState().trackFocusModeActivation();
        }
        propState.setFocusMode(!propState.focusMode);
        return;
      }

      if (ids.length === 0) return;

      if (key === "]") {
        e.preventDefault();
        propState.cycleFocusedProposal(1);
        return;
      }
      if (key === "[") {
        e.preventDefault();
        propState.cycleFocusedProposal(-1);
        return;
      }

      const targetId =
        propState.focusedProposalId && propState.proposals[propState.focusedProposalId]
          ? propState.focusedProposalId
          : ids[ids.length - 1];
      const proposal = propState.proposals[targetId];
      if (!proposal || proposal.is_regenerating) return;

      const docState = useDocumentStore.getState();
      const ctx = {
        activePaperId: docState.activePaperId ?? "",
        visibleSectionId: docState.visibleSectionId,
        scrollPosition: docState.scrollPosition,
      };

      if (key === "a") {
        e.preventDefault();
        void decision.accept(proposal.spec, proposal.surfaced_at, ctx);
      } else if (key === "x") {
        e.preventDefault();
        void decision.reject(proposal.spec, proposal.surfaced_at, ctx);
      } else if (key === "d") {
        e.preventDefault();
        propState.deferProposal(proposal.spec.id);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);
}
