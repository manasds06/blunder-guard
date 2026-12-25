"use client";

import { useState, type PointerEvent } from "react";
import type { GameStat } from "@/lib/stats/aggregate";

const day = (date: number) => new Date(date).toLocaleDateString("en", { day: "numeric", month: "short" });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** One bar per game, oldest first. Point at a bar to read it. */
export function BlunderBars({ games }: { games: GameStat[] }) {
  const [active, setActive] = useState<number | null>(null);
  const top = Math.max(1, ...games.map((g) => g.blunders));
  const last = games.length - 1;
  const at = games[active ?? last]!;

  return (
    <figure>
      <div className="flex h-52 items-end gap-0.5 border-b border-[var(--border-strong)]" onPointerLeave={() => setActive(null)}>
        {games.map((g, i) => (
          <button
            key={g.id}
            type="button"
            aria-label={`${day(g.date)}: ${plural(g.blunders, "blunder")}`}
            className="group flex h-full max-w-14 flex-1 flex-col items-center justify-end"
            onPointerEnter={() => setActive(i)}
            onFocus={() => setActive(i)}
            onBlur={() => setActive(null)}
          >
            {i === (active ?? last) && <span className="tabular mb-1 text-sm font-semibold">{g.blunders}</span>}
            <span
              className={`w-full max-w-6 rounded-t ${i === (active ?? last) ? "bg-[var(--fg)]" : "bg-[#7d858c]"}`}
              // A clean game still shows as a line, so it doesn't look like a gap
              style={{ height: g.blunders ? `${(g.blunders / top) * 84}%` : "3px" }}
            />
          </button>
        ))}
      </div>
      <figcaption className="mt-2 text-[0.9375rem] text-[var(--muted)]">
        {active === null ? "Latest game" : day(at.date)}: {plural(at.blunders, "blunder")} against a {at.botElo} opponent
      </figcaption>
    </figure>
  );
}

/** Puzzle rating after each attempt. Point at the line to read it. */
export function RatingLine({ points }: { points: { date: number; rating: number }[] }) {
  const [active, setActive] = useState<number | null>(null);
  const ratings = points.map((p) => p.rating);
  const [low, high] = [Math.min(...ratings), Math.max(...ratings)];
  const x = (i: number) => (i / (points.length - 1)) * 100;
  const y = (r: number) => 92 - ((r - low) / Math.max(1, high - low)) * 84;
  const shown = active ?? points.length - 1;
  const at = points[shown]!;

  function follow(e: PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - box.left) / box.width) * (points.length - 1));
    setActive(Math.max(0, Math.min(points.length - 1, i)));
  }

  return (
    <figure>
      <div className="flex gap-3">
        <div
          className="relative h-36 flex-1 border-b border-[var(--border-strong)]"
          role="img"
          aria-label={`Puzzle rating from ${ratings[0]} to ${ratings.at(-1)} over ${points.length} puzzles`}
          onPointerMove={follow}
          onPointerLeave={() => setActive(null)}
        >
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
            <polyline
              fill="none"
              stroke="var(--fg)"
              strokeWidth="2"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              points={ratings.map((r, i) => `${x(i)},${y(r)}`).join(" ")}
            />
          </svg>
          <span
            className="absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--fg)] ring-2 ring-[var(--bg)]"
            style={{ left: `${x(shown)}%`, top: `${y(at.rating)}%` }}
          />
        </div>
        <div className="tabular relative w-9 text-sm text-[var(--muted)]" aria-hidden>
          <span className="absolute -translate-y-1/2" style={{ top: `${y(high)}%` }}>{high}</span>
          {high !== low && <span className="absolute -translate-y-1/2" style={{ top: `${y(low)}%` }}>{low}</span>}
        </div>
      </div>
      <figcaption className="mt-2 text-[0.9375rem] text-[var(--muted)]">
        {active === null ? "Now" : day(at.date)}: rated {at.rating}
      </figcaption>
    </figure>
  );
}
