/**
 * Typed Event Bus for PaperKit's four-stage PCUI architecture (Paper Section 4).
 *
 * Enables decoupled communication, observability, and isolated testing across
 * Intent Resolution, Proposal Generation, Decision, and Persistence stages.
 */

import type { IntentSpec } from "@/schemas/intent";
import type { WidgetSpec } from "@/schemas/widget";
import type { DecisionRecord } from "@/schemas/decision";

export interface PaperKitEvents {
  "signal:detected": {
    detector: string;
    paperId: string;
    details: Record<string, unknown>;
    timestamp: string;
  };
  "intent:resolved": {
    intent: IntentSpec;
    timestamp: string;
  };
  "intent:discarded": {
    reason: "below_threshold" | "redundant";
    confidence: number;
    category: string;
    timestamp: string;
  };
  "proposal:surfaced": {
    spec: WidgetSpec;
    timestamp: string;
  };
  "proposal:decided": {
    record: DecisionRecord;
  };
  "widget:committed": {
    spec: WidgetSpec;
    operation: "add" | "modify";
    timestamp: string;
  };
  "widget:removed": {
    widgetId: string;
    reversible: boolean;
    timestamp: string;
  };
  "pdf:scrollTo": {
    paperId: string;
    page?: number;
    sectionId?: string;
    paragraphId?: string;
  };
}

type EventKey = keyof PaperKitEvents;
type Listener<K extends EventKey> = (payload: PaperKitEvents[K]) => void;

class TypedEventBus {
  private listeners = new Map<EventKey, Set<Listener<never>>>();
  private history: Array<{ event: EventKey; payload: unknown; at: string }> = [];
  private readonly maxHistory = 200;

  on<K extends EventKey>(event: K, listener: Listener<K>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as Listener<never>);
    return () => {
      set?.delete(listener as Listener<never>);
    };
  }

  emit<K extends EventKey>(event: K, payload: PaperKitEvents[K]): void {
    this.history.push({ event, payload, at: new Date().toISOString() });
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }
    const set = this.listeners.get(event);
    if (!set) return;
    for (const listener of set) {
      try {
        (listener as Listener<K>)(payload);
      } catch (err) {
        console.error(`[paperkitBus] listener error for "${event}":`, err);
      }
    }
  }

  getRecentEvents(limit = 50) {
    return this.history.slice(-limit);
  }
}

export const paperkitBus = new TypedEventBus();
