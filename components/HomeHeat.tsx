"use client";

import { useEffect, useMemo, useState } from "react";
import { Chess } from "chess.js";
import { Chessboard } from "react-chessboard";
import { HeatBoard } from "@/components/HeatBoard";
import { BANDS, inkOn, riskBand, temperature, type Temperature } from "@/lib/chess/heat";
import { boardTheme } from "@/lib/ui/board";

const OPERA =
  "e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#".split(" ");
const STEP_MS = 1300;
/** The still picture for people who prefer no motion: the queen sacrifice */
const STILL = 31;

const positions = (() => {
  const chess = new Chess();
  return [chess.fen(), ...OPERA.map((san) => (chess.move(san), chess.fen()))];
})();

/** The Opera Game plays itself while its heat moves around the board. */
export function OperaGame() {
  const [at, setAt] = useState(8);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    // Starts only for people who haven't asked their computer for less motion
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => (still ? setAt(STILL) : setPlaying(true)), 600);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!playing) return;
    const last = at === positions.length - 1;
    const timer = setTimeout(() => setAt(last ? 0 : at + 1), last ? STEP_MS * 3 : STEP_MS);
    return () => clearTimeout(timer);
  }, [playing, at]);

  const fen = positions[at]!;
  const options = useMemo(() => ({ id: "opera", position: fen, allowDragging: false, ...boardTheme }), [fen]);
  return (
    <figure>
      <HeatBoard fen={fen}>
        <Chessboard options={options} />
      </HeatBoard>
      <figcaption className="mt-3 flex items-center justify-between gap-4 text-[var(--muted)]">
        <span>Morphy’s Opera Game, Paris, 1858</span>
        <button type="button" className="btn btn-ghost" onClick={() => setPlaying((p) => !p)}>
          {playing ? "Pause" : "Play"}
        </button>
      </figcaption>
    </figure>
  );
}

const VERDICT: Record<Temperature, string> = {
  hot: "Hot. Players at this level often blunder here.",
  warm: "Warm. Players at this level sometimes slip here.",
  cool: "Cool. Players at this level rarely blunder here.",
};

/** One real position, and how risky the model finds it at each rating. */
export function RatingHeat({ fen, readings }: { fen: string; readings: { elo: number; logit: number }[] }) {
  const [index, setIndex] = useState(0);
  const current = readings[index]!;
  const options = useMemo(() => ({ id: "rating-board", position: fen, allowDragging: false, ...boardTheme }), [fen]);
  return (
    <section className="mx-auto grid w-full max-w-6xl items-center gap-x-16 gap-y-8 px-4 py-14 md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <HeatBoard fen={fen} hot={temperature(current.logit) === "hot"}>
        <Chessboard options={options} />
      </HeatBoard>
      <div>
        <h2 className="max-w-[20ch] text-3xl font-bold leading-tight tracking-[-0.03em] sm:text-4xl">
          The same position is hotter for some players than others
        </h2>
        <p className="mt-3 max-w-[56ch] text-lg leading-relaxed text-[var(--muted)]">
          White to move, from a real Lichess game. Pick a rating to see how risky it is at that level.
        </p>
        <div className="mt-7 flex h-32 items-end gap-1.5" role="radiogroup" aria-label="Player rating">
          {readings.map(({ elo, logit }, i) => {
            const band = riskBand(logit);
            return (
              <button
                key={elo}
                type="button"
                role="radio"
                aria-checked={i === index}
                className={`flex min-w-0 flex-1 items-end justify-center rounded-lg pb-2 text-sm font-bold sm:text-base ${
                  i === index ? "outline-3 outline-offset-3 outline-[var(--fg)]" : "hover:brightness-110"
                }`}
                style={{ background: BANDS[band], color: inkOn(band), height: `${36 + band * 8}%` }}
                onClick={() => setIndex(i)}
              >
                {elo}
              </button>
            );
          })}
        </div>
        <p className="mt-6 text-xl font-semibold" role="status" data-testid="home-heat">
          {VERDICT[temperature(current.logit)]}
        </p>
      </div>
    </section>
  );
}
