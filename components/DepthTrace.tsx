"use client";

import { useId } from "react";
import type { Classification } from "@/lib/coach/detector";
import { ALERT_DEPTH, depthOf } from "@/lib/coach/depth";
import type { Reading } from "@/hooks/useRisk";

const W = 640;
const H = 200;
const SURFACE = 40;
const FLOOR = 186;
const MIN_TURNS = 14;

const yOf = (depth: number) => SURFACE + 8 + depth * (FLOOR - SURFACE - 8);

/** A line through the points that never overshoots them */
function seabed(points: { x: number; y: number }[]): string {
  return points
    .map((p, i) => {
      const prev = points[i - 1];
      if (!prev) return `M${p.x} ${p.y}`;
      const mid = (prev.x + p.x) / 2;
      return `C${mid} ${prev.y} ${mid} ${p.y} ${p.x} ${p.y}`;
    })
    .join("");
}

export function Boat({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`} className="boat" aria-hidden>
      <path d="M-15 -5H15L10 5H-9Z" fill="var(--fg)" />
      <path d="M-1 -8V-30L12 -8Z" fill="var(--panel)" stroke="var(--fg)" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M-4 -8V-24L-12 -8Z" fill="var(--panel)" stroke="var(--fg)" strokeWidth="1.5" strokeLinejoin="round" />
    </g>
  );
}

/** Chart symbols: a rock for a mistake, a wreck for a blunder */
function Hazard({ x, y, wreck }: { x: number; y: number; wreck: boolean }) {
  return (
    <g transform={`translate(${x} ${y})`} stroke="var(--danger)" strokeWidth="2.5" strokeLinecap="round">
      <circle r="11" fill="var(--panel)" strokeWidth="2" strokeDasharray="1 5" />
      {wreck ? <path d="M-8 0H8M-4 -3.5V3.5M0 -6V6M4 -3.5V3.5" /> : <path d="M-5.5 0H5.5M0 -5.5V5.5" />}
    </g>
  );
}

type Props = {
  readings: Reading[];
  /** Verdicts by ply, to mark where the player slipped */
  verdicts: Record<number, Classification>;
  /** Where the boat sits; defaults to the last reading */
  at?: number;
  onSelect?: (ply: number) => void;
};

/** The game as a passage over a seabed: shallow water is where players at this level blunder. */
export function DepthTrace({ readings: all, verdicts, at, onSelect }: Props) {
  // The opening has no readings, so the passage starts at the first one
  const start = all.findIndex((r) => r.logit !== null);
  const readings = start < 0 ? [] : all.slice(start);
  const clip = useId();
  const first = readings[0]?.ply ?? 0;
  const turns = Math.max(MIN_TURNS, readings.length);
  const xOf = (ply: number) => 24 + ((ply - first) / 2) * ((W - 48) / (turns - 1));
  const points = readings.flatMap((r) =>
    r.logit === null ? [] : [{ ply: r.ply, x: xOf(r.ply), y: yOf(depthOf(r.logit)) }],
  );
  const line = seabed(points);
  const boatPly = Math.max(first, at ?? readings.at(-1)?.ply ?? first);
  const slips = readings.flatMap((r) => {
    const verdict = verdicts[r.ply];
    if (verdict !== "BLUNDER" && verdict !== "MISTAKE") return [];
    const y = points.find((p) => p.ply === r.ply)?.y ?? FLOOR;
    return [{ ply: r.ply, x: xOf(r.ply), y: Math.min(y, FLOOR - 8), verdict }];
  });

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" data-testid="depth-trace"
      aria-label={`Depth over ${points.length} of your turns, with ${slips.length} mistakes marked`}>
      <defs>
        <clipPath id={clip}>
          <rect x="0" y={SURFACE} width={W} height={H - SURFACE} />
        </clipPath>
      </defs>
      <rect y={SURFACE} width={W} height={H - SURFACE} fill="var(--shoal)" />
      <g clipPath={`url(#${clip})`}>
        {points.length > 0 && (
          <>
            <path d={`${line}V${H}H${points[0]!.x}Z`} fill="var(--land)" />
            <path d={line} fill="none" stroke="var(--fg)" strokeWidth="2" />
          </>
        )}
        {points.map((p) => <circle key={p.ply} cx={p.x} cy={p.y} r="3" fill="var(--fg)" />)}
      </g>
      <line x1="0" x2={W} y1={yOf(ALERT_DEPTH)} y2={yOf(ALERT_DEPTH)} stroke="var(--danger)" strokeWidth="1.5" strokeDasharray="10 6" />
      <line x1="0" x2={W} y1={SURFACE} y2={SURFACE} stroke="var(--fg)" strokeWidth="1.5" />
      {slips.map((s) => <Hazard key={s.ply} x={s.x} y={s.y} wreck={s.verdict === "BLUNDER"} />)}
      <Boat x={xOf(boatPly)} y={SURFACE - 3} />
      {onSelect &&
        readings.map((r) => (
          <rect key={r.ply} x={xOf(r.ply) - 11} width="22" height={H} fill="transparent" className="cursor-pointer" onClick={() => onSelect(r.ply)}>
            <title>{`Move ${Math.floor(r.ply / 2) + 1}`}</title>
          </rect>
        ))}
    </svg>
  );
}
