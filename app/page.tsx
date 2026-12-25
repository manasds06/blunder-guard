import { readFileSync } from "node:fs";
import { join } from "node:path";
import Link from "next/link";
import { OperaGame, RatingLight } from "@/components/HomeLight";
import { riskFeatures, riskLogit, type Trees } from "@/lib/coach/risk";

// A position from the October 2026 test games; the evaluation is Lichess's
const FEN = "rn2kb1r/ppp2p1p/6p1/3pp3/6nq/1P2QN2/P1PP3P/RNB1KR2 w Qkq - 0 11";
const GAME = { ply: 20, cp: 5 };
const ELOS = [600, 800, 1000, 1200, 1400, 1600, 1800];

const places = [
  { href: "/play", title: "Play", body: "Opponents from 400 to 2000. The sun drops when your turn is risky, and the coach explains every move." },
  { href: "/puzzles", title: "Puzzles", body: "Positions at your level. The ones you miss come back later, until you know them." },
  { href: "/analyze", title: "Analyze", body: "Paste a game to see its three worst moments and which turns were riskiest." },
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
      <section className="mx-auto grid w-full max-w-[86rem] items-center gap-x-14 gap-y-14 px-4 pb-16 pt-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,min(50rem,calc((100svh-13rem)*1.27)))]">
        <div>
          <h1 className="max-w-[11ch] text-5xl font-semibold leading-[0.98] tracking-[-0.045em] sm:text-6xl xl:text-7xl">
            Watch the light before you move
          </h1>
          <p className="mt-6 max-w-[42ch] text-lg leading-relaxed text-[var(--muted)]">
            Most chess apps show you a blunder after you play it. Here, the sun sinks when you’re about to face
            a position where players like you go wrong.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/play" className="btn btn-primary px-6 py-3 text-lg">Play a game</Link>
            <Link href="/puzzles" className="btn btn-ghost px-6 py-3 text-lg">Solve puzzles</Link>
          </div>
        </div>
        <OperaGame />
      </section>

      <RatingLight fen={FEN} readings={readings} />

      <section className="mx-auto grid w-full max-w-6xl gap-x-16 gap-y-12 px-4 py-14 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <ul>
          {places.map((p) => (
            <li key={p.href} className="border-b border-[var(--border)] last:border-0">
              <Link href={p.href} className="group grid gap-x-6 gap-y-1 py-5 sm:grid-cols-[9rem_1fr] sm:items-baseline">
                <span className="text-2xl font-semibold tracking-[-0.03em] group-hover:text-[var(--accent)]">{p.title}</span>
                <span className="leading-relaxed text-[var(--muted)]">{p.body}</span>
              </Link>
            </li>
          ))}
        </ul>
        <div className="leading-relaxed text-[var(--muted)]">
          <h2 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg)]">How far to trust it</h2>
          <p className="mt-3">
            In a test on games it had never seen, real players blundered in 22% of the positions where the
            sun is low, against 8% of all positions. It misses about two blunders in three, so stay careful in clear light too.
          </p>
          <p className="mt-3">
            It learned from 300,000 positions in real games. Everything runs on your own computer, and you don’t need an account.
          </p>
        </div>
      </section>
    </>
  );
}
