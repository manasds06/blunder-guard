"use client";

import { useEffect, useState } from "react";
import { Chess } from "chess.js";
import { Board } from "@/components/Board";
import { duskOf, lightOf, type Light } from "@/lib/coach/light";

const OPERA =
  "e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#".split(" ");
/** The model's reading of each of White's turns, for a player rated 1000 (half-move played: logit) */
const WHITE_TURNS: Record<number, number> = {
  6: -4.08, 8: -3.49, 10: -2.51, 12: -1.44, 14: -1.54, 16: -1.95, 18: -1.41, 20: -3.06, 22: -3.05, 24: -3.14, 26: -2.78,
};
const STEP_MS = 1700;
const START = 6;
/** The still picture for people who prefer no motion: just before the knight sacrifice */
const STILL = 18;

const game = (() => {
  const chess = new Chess();
  let light = 0;
  return [null, ...OPERA].map((san, ply) => {
    const m = san ? chess.move(san) : null;
    if (ply in WHITE_TURNS) light = duskOf(WHITE_TURNS[ply]!);
    return { fen: chess.fen(), last: m && { from: m.from as string, to: m.to as string }, light };
  });
})();

/** The Opera Game plays itself while the sun follows White's risk. */
export function OperaGame() {
  const [at, setAt] = useState(START);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => (still ? setAt(STILL) : setPlaying(true)), 1500);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!playing) return;
    const last = at === game.length - 1;
    const timer = setTimeout(() => setAt(last ? 0 : at + 1), last ? STEP_MS * 3 : STEP_MS);
    return () => clearTimeout(timer);
  }, [playing, at]);

  const { fen, last, light } = game[at]!;
  return (
    <figure>
      <Board id="opera" fen={fen} lastMove={last} dusk={light} lightsPage />
      <figcaption className="mt-6 flex items-center justify-between gap-4 text-[var(--muted)]">
        <span>Morphy’s Opera Game, 1858. The sun follows White’s risk.</span>
        <button type="button" className="btn btn-ghost" onClick={() => setPlaying((p) => !p)}>
          {playing ? "Pause" : "Play"}
        </button>
      </figcaption>
    </figure>
  );
}

const VERDICT: Record<Light, string> = {
  low: "Players at this level often blunder here.",
  fading: "Players at this level sometimes slip here.",
  clear: "Players at this level rarely blunder here.",
};

/** One real position, and how risky the model finds it at each rating. */
export function RatingLight({ fen, readings }: { fen: string; readings: { elo: number; logit: number }[] }) {
  const [index, setIndex] = useState(0);
  const { elo, logit } = readings[index]!;
  return (
    <section className="mx-auto grid w-full max-w-6xl items-center gap-x-20 gap-y-12 px-4 py-20 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <Board id="rating-board" fen={fen} dusk={duskOf(logit)} />
      <div>
        <h2 className="max-w-[18ch] text-3xl font-semibold leading-[1.05] tracking-[-0.035em] sm:text-[2.75rem]">
          It’s later in the day for some players
        </h2>
        <p className="mt-4 max-w-[48ch] text-lg leading-relaxed text-[var(--muted)]">
          White to move, from a real Lichess game. The same position is much riskier for a beginner. Move the slider and
          watch the shadows.
        </p>
        <label htmlFor="home-elo" className="mt-8 block text-2xl font-semibold tabular">
          Rated {elo}
        </label>
        <input
          id="home-elo"
          type="range"
          className="mt-3 w-full max-w-md"
          min={0}
          max={readings.length - 1}
          value={index}
          aria-valuetext={`Rated ${elo}`}
          onChange={(e) => setIndex(Number(e.target.value))}
        />
        <p className="mt-3 text-lg" role="status" data-testid="home-light">
          {VERDICT[lightOf(logit)]}
        </p>
      </div>
    </section>
  );
}
