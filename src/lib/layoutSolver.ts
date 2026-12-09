/**
 * Cassowary Linear Constraint Layout Solver for PaperKit (Paper Section 4).
 *
 * Uses `@lume/kiwi` (TypeScript implementation of the Cassowary simplex algorithm)
 * to position pending proposals and committed overlays on the PDF surface without
 * overlap while keeping widgets as close as possible to their document anchors:
 *
 *   Hard / strong constraints:
 *     - y_i >= PAGE_MARGIN_PX                          (Required: stay below top edge)
 *     - y_i + h_i <= pageHeight - PAGE_MARGIN_PX       (Strong: keep within page bottom)
 *     - y_i >= y_{i-1} + h_{i-1} + MIN_GAP_PX          (Strong: prevent vertical overlap)
 *   Soft anchor-stay preferences:
 *     - y_i == preferredTop_i   (Strength.medium for committed widgets;
 *                                Strength.weak for pending ghost proposals so
 *                                committed widgets hold their anchor first)
 */

import { Constraint, Expression, Operator, Solver, Strength, Variable } from "@lume/kiwi";

export interface OverlayLayoutItem {
  id: string;
  /** Desired top coordinate in CSS px */
  preferredTop: number;
  /** Element height in CSS px */
  height: number;
  /** Lane: left margin (definitions), right margin (annotations/controls), or inline (highlights) */
  lane: "left" | "right" | "inline";
  /** Committed items have stronger stay weight than proposed items */
  committed: boolean;
}

const MIN_GAP_PX = 8;
const PAGE_MARGIN_PX = 8;

/**
 * Solves vertical non-overlap constraints per lane on a PDF page using Cassowary.
 * Returns a map of item id -> resolved `top` coordinate in CSS px.
 */
export function solveOverlayVerticalLayout(
  items: OverlayLayoutItem[],
  pageHeight: number
): Record<string, number> {
  const result: Record<string, number> = {};
  const lanes: Array<OverlayLayoutItem["lane"]> = ["left", "right"];
  const maxBottom = Math.max(pageHeight - PAGE_MARGIN_PX, 200);

  // Inline highlights stay strictly anchored to their text bbox
  for (const item of items) {
    if (item.lane === "inline") {
      result[item.id] = item.preferredTop;
    }
  }

  for (const lane of lanes) {
    const laneItems = items
      .filter((i) => i.lane === lane)
      .sort((a, b) => {
        if (Math.abs(a.preferredTop - b.preferredTop) < 2) {
          // Committed widgets hold their anchor first; proposals yield below
          if (a.committed !== b.committed) return a.committed ? -1 : 1;
        }
        return a.preferredTop - b.preferredTop;
      });

    if (laneItems.length === 0) continue;

    const solver = new Solver();
    const vars: Variable[] = [];

    for (let i = 0; i < laneItems.length; i++) {
      const item = laneItems[i];
      const y = new Variable(item.id);
      vars.push(y);

      // Required: keep below top page margin
      solver.addConstraint(
        new Constraint(y, Operator.Ge, PAGE_MARGIN_PX, Strength.required)
      );

      // Required: non-overlap inequality y_i >= y_{i-1} + h_{i-1} + MIN_GAP_PX
      if (i > 0) {
        const prevItem = laneItems[i - 1];
        const prevVar = vars[i - 1];
        solver.addConstraint(
          new Constraint(
            y,
            Operator.Ge,
            new Expression(prevVar, prevItem.height + MIN_GAP_PX),
            Strength.required
          )
        );
      }

      // Medium: keep within page bottom when space allows (degrades gracefully on extreme overflow)
      solver.addConstraint(
        new Constraint(
          new Expression(y, item.height),
          Operator.Le,
          maxBottom,
          Strength.medium
        )
      );

      // Weak: stay close to anchor (committed widgets have higher stay weight than pending proposals)
      const clampedPreferred = Math.max(
        PAGE_MARGIN_PX,
        Math.min(item.preferredTop, Math.max(PAGE_MARGIN_PX, maxBottom - item.height))
      );
      const stayStrength = item.committed
        ? Strength.create(0, 0, 10)
        : Strength.create(0, 0, 1);
      solver.addConstraint(
        new Constraint(y, Operator.Eq, clampedPreferred, stayStrength)
      );
    }

    solver.updateVariables();

    laneItems.forEach((item, idx) => {
      result[item.id] = Math.round(vars[idx].value() * 10) / 10;
    });
  }

  return result;
}
