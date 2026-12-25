"use client";

import type { Reading } from "@/hooks/useRisk";
import { BANDS, riskBand, temperature, type Temperature } from "@/lib/chess/heat";

const COPY: Record<Temperature, { title: string; body: string }> = {
  hot: { title: "It’s hot in here", body: "Players at this level often blunder in positions like this." },
  warm: { title: "Warming up", body: "Players at this level sometimes slip in positions like this." },
  cool: { title: "Cool and calm", body: "Players at this level rarely blunder in positions like this." },
};

type Props = {
  readings: Reading[];
  playersTurn: boolean;
  /** False when the player switched off warnings: only turns already played are described */
  live: boolean;
};

/** How risky the player's turn is, in words. */
export function TurnHeat({ readings, playersTurn, live }: Props) {
  const latest = readings.at(-1);
  const started = readings.some((r) => r.logit !== null);
  const logit = latest?.logit ?? null;
  const copy = !started
    ? { title: "Fresh board", body: "Heat readings start after the first few moves." }
    : logit === null
      ? { title: "No reading", body: "One side is too far ahead for a useful reading." }
      : COPY[temperature(logit)];
  // The darkest bands would vanish against the page
  const color = logit === null ? "var(--fg)" : BANDS[Math.max(4, riskBand(logit))];

  return (
    <section data-testid="turn-heat" className="min-h-[8.5rem]">
      <h2 className="text-4xl font-bold leading-none tracking-[-0.035em] xl:text-[3.25rem]" style={{ color: logit !== null && temperature(logit) === "cool" ? "var(--fg)" : color }}>
        {copy.title}
      </h2>
      <p className="mt-3 max-w-[34ch] leading-relaxed text-[var(--muted)]">
        {logit !== null && (!playersTurn || !live) ? "On your last turn: " : ""}
        {copy.body}
      </p>
    </section>
  );
}
