"use client";

import { DepthTrace } from "@/components/DepthTrace";
import type { Reading } from "@/hooks/useRisk";
import { waterAt, type Water } from "@/lib/coach/depth";
import type { Classification } from "@/lib/coach/detector";

const WATER: Record<Water, { title: string; body: string }> = {
  shallow: { title: "Shallow water", body: "Players at this level often blunder here." },
  middling: { title: "Some water beneath you", body: "Players at this level sometimes slip here." },
  deep: { title: "Deep water", body: "Players at this level rarely blunder here." },
};

type Props = {
  readings: Reading[];
  verdicts: Record<number, Classification>;
  playersTurn: boolean;
  /** False when the player switched off warnings: only turns already played are shown */
  live: boolean;
  dangerMap: boolean;
  onSelect: (ply: number) => void;
};

/** What the water is like now, and the whole passage so far. */
export function DepthPanel({ readings, verdicts, playersTurn, live, dangerMap, onSelect }: Props) {
  const latest = readings.at(-1);
  const now = !latest || readings.every((r) => r.logit === null)
    ? { title: "Not charted yet", body: "Depth readings start after the first few moves." }
    : latest.logit === null
      ? { title: "No reading here", body: "The chart covers neither the opening nor games that are already decided." }
      : WATER[waterAt(latest.logit)];
  const old = !playersTurn || !live;

  return (
    <section className="card overflow-hidden" aria-label="Depth under you" data-testid="depth-panel">
      <div className="px-4 pb-2 pt-3">
        <h2 className="font-[family-name:var(--font-display)] text-2xl font-medium italic leading-tight">{now.title}</h2>
        <p className="text-sm text-[var(--muted)]">
          {old && latest && latest.logit !== null ? "On your last turn. " : ""}
          {now.body}
        </p>
      </div>
      <DepthTrace readings={readings} verdicts={verdicts} onSelect={onSelect} />
      <p className="border-t border-[var(--border)] px-4 py-2 text-sm leading-snug text-[var(--muted)]">
        {dangerMap
          ? "Danger map: green squares are theirs, and each number is how many more pieces cover the square. Ringed pieces of yours can be taken."
          : "When the seabed reaches the dashed line, players at this level often blunder. Stay alert in deep water too: most blunders come without a warning."}
      </p>
    </section>
  );
}
