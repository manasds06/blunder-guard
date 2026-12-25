"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Chessboard } from "react-chessboard";
import { ChartFrame } from "@/components/ChartFrame";
import { DangerMap, controlStyles } from "@/components/DangerMap";
import { Boat } from "@/components/DepthTrace";
import { boardControl } from "@/lib/chess/control";
import { ALERT_DEPTH, depthOf, waterAt, type Water } from "@/lib/coach/depth";
import { boardTheme } from "@/lib/ui/board";

const VERDICT: Record<Water, string> = {
  shallow: "Shallow. Players at this level often blunder here.",
  middling: "Some water. Players at this level sometimes slip here.",
  deep: "Deep. Players at this level rarely blunder here.",
};

const W = 1200;
const H = 230;
const SURFACE = 44;
const yOf = (depth: number) => SURFACE + 6 + depth * 240;

/** One real position, and how deep the model finds it at each rating. */
export function HomeChart({ fen, soundings }: { fen: string; soundings: { elo: number; logit: number }[] }) {
  const [index, setIndex] = useState(0);
  const { elo, logit } = soundings[index]!;
  const water = waterAt(logit);
  const control = useMemo(() => boardControl(fen, "w"), [fen]);
  const options = useMemo(
    () => ({ id: "home-board", position: fen, allowDragging: false, squareStyles: controlStyles(control), ...boardTheme }),
    [fen, control],
  );

  const xOf = (i: number) => ((i + 0.5) / soundings.length) * W;
  const points = soundings.map((s, i) => ({ x: xOf(i), y: yOf(depthOf(s.logit)) }));
  const bed = points
    .map((p, i) => {
      const prev = points[i - 1];
      if (!prev) return `M0 ${p.y - 8}L${p.x} ${p.y}`;
      const mid = (prev.x + p.x) / 2;
      return `C${mid} ${prev.y} ${mid} ${p.y} ${p.x} ${p.y}`;
    })
    .join("");

  return (
    <section>
      <div className="mx-auto grid w-full max-w-6xl items-center gap-x-14 gap-y-8 px-4 pb-6 pt-8 md:grid-cols-[minmax(0,1fr)_minmax(0,19rem)] md:pt-6">
        <div>
          <h1 className="max-w-[16ch] font-[family-name:var(--font-display)] text-5xl font-medium italic leading-[1.02] sm:text-6xl">
            Know where the water gets shallow
          </h1>
          <p className="mt-5 max-w-[46ch] text-lg leading-relaxed">
            Most chess apps tell you about a blunder after you play it. Blunder Guard has studied 300,000
            positions from real games, so it can warn you while you still have a choice.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href="/play" className="btn btn-primary px-5 py-2.5 text-lg">
              Play a game
            </Link>
            <Link href="/puzzles" className="btn btn-ghost px-5 py-2.5 text-lg">
              Solve puzzles
            </Link>
          </div>
        </div>
        <figure>
          <ChartFrame danger={water === "shallow"}>
            <Chessboard options={options} />
            <DangerMap control={control} orientation="white" />
          </ChartFrame>
          <figcaption className="mt-2 text-sm leading-snug text-[var(--muted)]">
            White to move, from a real Lichess game. Black controls the green squares. Ringed pieces can be taken.
          </figcaption>
        </figure>
      </div>

      <div className="mx-auto flex max-w-6xl flex-wrap items-baseline gap-x-4 px-4 pb-14">
        <label htmlFor="home-elo" className="font-[family-name:var(--font-display)] text-2xl italic">
          The same position for a player rated {elo}
        </label>
        <p className="text-lg" role="status" data-testid="home-water">{VERDICT[water]}</p>
        <p className="text-[var(--muted)]">Drag the boat to change the rating.</p>
      </div>
      <div className="relative overflow-x-clip">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-44 w-full sm:h-56" aria-hidden>
          <rect y={SURFACE} width={W} height={H} fill="var(--shoal)" />
          <path d={`${bed}L${W} ${points.at(-1)!.y + 6}V${H}H0Z`} fill="var(--land)" />
          <path d={`${bed}L${W} ${points.at(-1)!.y + 6}`} fill="none" stroke="var(--fg)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          <line x2={W} y1={yOf(ALERT_DEPTH)} y2={yOf(ALERT_DEPTH)} stroke="var(--danger)" strokeWidth="2" strokeDasharray="10 6" vectorEffect="non-scaling-stroke" />
          <line x2={W} y1={SURFACE} y2={SURFACE} stroke="var(--fg)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
        {/* The boat is the slider's handle: the real one lies invisibly over it */}
        <input
          id="home-elo"
          type="range"
          className="peer absolute z-10 block h-20 cursor-ew-resize opacity-0"
          style={{
            insetInline: `calc(${50 / soundings.length}% - 8px)`,
            width: `calc(${100 - 100 / soundings.length}% + 16px)`,
            bottom: `${(1 - SURFACE / H) * 100}%`,
          }}
          min={0}
          max={soundings.length - 1}
          value={index}
          aria-valuetext={`${elo}`}
          onChange={(e) => setIndex(Number(e.target.value))}
        />
        <div
          className="boat-slot absolute w-16 -translate-x-1/2 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4"
          style={{ left: `${((index + 0.5) / soundings.length) * 100}%`, bottom: `${(1 - SURFACE / H) * 100}%` }}
        >
          <svg viewBox="-20 -34 40 39" className="block w-full">
            <Boat x={0} y={0} />
          </svg>
        </div>
        <div className="absolute inset-x-0 bottom-3 flex text-base tabular" aria-hidden>
          {soundings.map((s) => (
            <span key={s.elo} className={`flex-1 text-center ${s.elo === elo ? "font-bold" : ""}`}>{s.elo}</span>
          ))}
        </div>
      </div>
    </section>
  );
}
