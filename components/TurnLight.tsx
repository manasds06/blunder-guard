"use client";

import type { Reading } from "@/hooks/useRisk";
import { lightOf, type Light } from "@/lib/coach/light";

const COPY: Record<Light, { title: string; body: string }> = {
  low: { title: "The sun is low", body: "Players at this level often blunder in positions like this. Take your time." },
  fading: { title: "The light is going", body: "Players at this level sometimes slip in positions like this." },
  clear: { title: "Clear morning", body: "Players at this level rarely blunder in positions like this." },
};

type Props = {
  readings: Reading[];
  playersTurn: boolean;
  /** False when the player switched off warnings: only turns already played are described */
  live: boolean;
};

/** How risky the player's turn is, in words. */
export function TurnLight({ readings, playersTurn, live }: Props) {
  const logit = readings.at(-1)?.logit ?? null;
  const copy = !readings.some((r) => r.logit !== null)
    ? { title: "A new day", body: "The sun starts to move after the first few turns. The lower it gets, the easier it is to blunder." }
    : logit === null
      ? { title: "No reading", body: "One side is too far ahead for a useful reading." }
      : COPY[lightOf(logit)];

  return (
    <section data-testid="turn-light" className="min-h-[7.5rem]">
      <h2 className="text-[2.125rem] font-semibold leading-none tracking-[-0.035em]">{copy.title}</h2>
      <p className="mt-2.5 max-w-[38ch] leading-relaxed text-[var(--muted)]">
        {logit !== null && (!playersTurn || !live) ? "On your last turn: " : ""}
        {copy.body}
      </p>
    </section>
  );
}
