"use client";

import type { Reading } from "@/hooks/useRisk";
import { BANDS, riskBand } from "@/lib/chess/heat";
import type { Classification } from "@/lib/coach/detector";

type Props = {
  readings: Reading[];
  verdicts: Record<number, Classification>;
  selected?: number;
  onSelect: (ply: number) => void;
};

/** A whole game at a glance: one bar per turn, taller and hotter where players at this level blunder. */
export function HeatStrip({ readings, verdicts, selected, onSelect }: Props) {
  return (
    <div className="flex h-36 items-end gap-[2px]" data-testid="heat-strip">
      {readings.map(({ ply, logit }) => {
        const band = logit === null ? null : riskBand(logit);
        const slip = verdicts[ply] === "BLUNDER" ? "??" : verdicts[ply] === "MISTAKE" ? "?" : "";
        return (
          <button
            key={ply}
            type="button"
            className="group flex h-full min-w-0 flex-1 flex-col justify-end"
            aria-label={`Move ${Math.floor(ply / 2) + 1}${slip === "??" ? ", blunder" : slip ? ", mistake" : ""}`}
            aria-current={selected === ply || undefined}
            onClick={() => onSelect(ply)}
          >
            <span className="text-center text-sm font-bold leading-5">{slip}</span>
            <span
              className={`block rounded-[3px] ${selected === ply ? "outline-2 outline-offset-1 outline-[var(--fg)]" : "group-hover:brightness-125"}`}
              style={{
                height: band === null ? "6%" : `${14 + band * 8}%`,
                background: band === null ? "var(--border-strong)" : BANDS[band],
              }}
            />
          </button>
        );
      })}
    </div>
  );
}
