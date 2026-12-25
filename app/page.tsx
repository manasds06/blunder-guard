import { readFileSync } from "node:fs";
import { join } from "node:path";
import Link from "next/link";
import { HomeActions } from "@/components/HomeActions";
import { OperaGame, RatingLight } from "@/components/HomeLight";
import { riskFeatures, riskLogit, type Trees } from "@/lib/coach/risk";

// A position from the October 2026 test games; the evaluation is Lichess's
const FEN = "rn2kb1r/ppp2p1p/6p1/3pp3/6nq/1P2QN2/P1PP3P/RNB1KR2 w Qkq - 0 11";
const GAME = { ply: 20, cp: 5 };
const ELOS = [600, 800, 1000, 1200, 1400, 1600, 1800];

const places = [
  { href: "/play", title: "Play", body: "Opponents from 400 to 2000, and a coach after every move." },
  { href: "/puzzles", title: "Puzzles", body: "Positions at your level. The ones you miss come back." },
  { href: "/analyze", title: "Analyze", body: "Your three worst moments in any game, explained." },
  { href: "/openings", title: "Openings", body: "Drill the first moves and learn why they work." },
];

export default function Home() {
  const trees = JSON.parse(readFileSync(join(process.cwd(), "public/models/blunder-trees.json"), "utf8")) as Trees;
  const readings = ELOS.map((elo) => ({
    elo,
    logit: riskLogit(trees, riskFeatures(FEN, { elo, opponentElo: elo, ...GAME })),
  }));

  return (
    <>
      <section className="mx-auto grid w-full max-w-[86rem] items-center gap-x-14 gap-y-14 px-4 pb-12 pt-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,min(50rem,calc((100svh-13rem)*1.27)))]">
        <div>
          <h1 className="max-w-[11ch] text-5xl font-semibold leading-[0.98] tracking-[-0.045em] sm:text-6xl xl:text-7xl">
            Watch the light before you move
          </h1>
          <p className="mt-6 max-w-[42ch] text-lg leading-relaxed text-[var(--muted)]">
            Most chess apps show you a blunder after you play it. Here, the sun sinks when you’re about to face
            a position where players like you go wrong.
          </p>
          <HomeActions />
        </div>
        <OperaGame />
      </section>

      <nav aria-label="What you can do" className="mx-auto w-full max-w-[86rem] px-4">
        <ul className="grid gap-x-10 border-t border-[var(--border-strong)] sm:grid-cols-2 lg:grid-cols-4">
          {places.map((p) => (
            <li key={p.href}>
              <Link href={p.href} className="group block py-6">
                <span className="text-2xl font-semibold tracking-[-0.03em] underline-offset-4 group-hover:underline">{p.title}</span>
                <span className="mt-1.5 block leading-snug text-[var(--muted)]">{p.body}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <RatingLight fen={FEN} readings={readings} />

      <section className="mx-auto w-full max-w-[86rem] px-4 pb-16">
        <div className="grid gap-x-10 gap-y-4 border-t border-[var(--border-strong)] pt-6 leading-relaxed text-[var(--muted)] lg:grid-cols-3">
          <h2 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg)]">How far to trust the sun</h2>
          <p>
            In a test on games it had never seen, real players blundered in 22% of the positions where the
            sun is low, against 8% of all positions. It misses about two blunders in three, so stay careful in clear light too.
          </p>
          <p>
            It learned from 300,000 positions in real games. Everything runs on your own computer, and you don’t need an account.
          </p>
        </div>
      </section>
    </>
  );
}
