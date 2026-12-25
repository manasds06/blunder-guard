import { readFileSync } from "node:fs";
import { join } from "node:path";
import Link from "next/link";
import { OperaGame, RatingHeat } from "@/components/HomeHeat";
import { riskFeatures, riskLogit, type Trees } from "@/lib/coach/risk";

// A position from the October 2026 test games; the evaluation is Lichess's
const FEN = "rn2kb1r/ppp2p1p/6p1/3pp3/6nq/1P2QN2/P1PP3P/RNB1KR2 w Qkq - 0 11";
const GAME = { ply: 20, cp: 5 };
const ELOS = [600, 800, 1000, 1200, 1400, 1600, 1800];

const places = [
  { href: "/play", title: "Play", body: "Opponents from 400 to 2000. The board heats up where the fight is, and the coach explains every move." },
  { href: "/puzzles", title: "Puzzles", body: "Positions at your level. The ones you miss come back later, until you know them." },
  { href: "/analyze", title: "Analyze", body: "Paste a game to see its three worst moments and which turns were hot." },
  { href: "/openings", title: "Openings", body: "Drill the first moves and learn what each one is for." },
];

export default function Home() {
  const trees = JSON.parse(readFileSync(join(process.cwd(), "public/models/blunder-trees.json"), "utf8")) as Trees;
  const readings = ELOS.map((elo) => ({
    elo,
    logit: riskLogit(trees, riskFeatures(FEN, { elo, opponentElo: elo, ...GAME })),
  }));

  return (
    <>
      <section className="mx-auto grid w-full max-w-6xl items-center gap-x-16 gap-y-10 px-4 pb-14 pt-6 md:grid-cols-[minmax(0,1fr)_minmax(0,min(34rem,calc(100svh-11rem)))]">
        <div>
          <h1 className="text-5xl font-bold leading-[0.98] tracking-[-0.045em] sm:text-6xl lg:text-7xl">
            See the heat before you get burned
          </h1>
          <p className="mt-6 max-w-[44ch] text-lg leading-relaxed text-[var(--muted)]">
            Most chess apps tell you about a blunder after you play it. Blunder Guard learned from 300,000
            positions in real games, so it can warn you while you still have a choice.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/play" className="btn btn-primary px-6 py-3 text-lg">Play a game</Link>
            <Link href="/puzzles" className="btn btn-ghost px-6 py-3 text-lg">Solve puzzles</Link>
          </div>
        </div>
        <OperaGame />
      </section>

      <div className="bg-[var(--panel)]">
        <RatingHeat fen={FEN} readings={readings} />
      </div>

      <section className="mx-auto grid w-full max-w-6xl gap-x-16 gap-y-12 px-4 py-14 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <ul>
          {places.map((p) => (
            <li key={p.href} className="border-b border-[var(--border)] last:border-0">
              <Link href={p.href} className="group grid gap-x-6 gap-y-1 py-5 sm:grid-cols-[9rem_1fr] sm:items-baseline">
                <span className="text-2xl font-bold tracking-[-0.03em] group-hover:text-[var(--accent)]">{p.title}</span>
                <span className="leading-relaxed text-[var(--muted)]">{p.body}</span>
              </Link>
            </li>
          ))}
        </ul>
        <div className="leading-relaxed text-[var(--muted)]">
          <h2 className="text-2xl font-bold tracking-[-0.03em] text-[var(--fg)]">How far to trust it</h2>
          <p className="mt-3">
            In a test on games it had never seen, real players blundered in 22% of the positions it calls hot,
            against 8% of all positions. It still misses about two blunders in three, so stay careful when it’s cool.
          </p>
          <p className="mt-3">Everything runs on your own computer, and you don’t need an account.</p>
        </div>
      </section>
    </>
  );
}
