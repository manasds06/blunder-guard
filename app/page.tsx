import { readFileSync } from "node:fs";
import { join } from "node:path";
import Link from "next/link";
import { HomeChart } from "@/components/HomeChart";
import { riskFeatures, riskLogit, type Trees } from "@/lib/coach/risk";

// A position from the October 2026 test games; the evaluation is Lichess's
const FEN = "rn2kb1r/ppp2p1p/6p1/3pp3/6nq/1P2QN2/P1PP3P/RNB1KR2 w Qkq - 0 11";
const GAME = { ply: 20, cp: 5 };
const ELOS = [600, 800, 1000, 1200, 1400, 1600, 1800];

const places = [
  { href: "/play", title: "Play", body: "Opponents from 400 to 2000. The chart shows how tricky each of your turns is, and the coach explains every move." },
  { href: "/puzzles", title: "Puzzles", body: "Positions at your level. The ones you miss come back later, until you know them." },
  { href: "/analyze", title: "Analyze", body: "Paste a game to see its three worst moments and where the water was shallow." },
  { href: "/openings", title: "Openings", body: "Drill the first moves and learn what each one is for." },
];

export default function Home() {
  const trees = JSON.parse(readFileSync(join(process.cwd(), "public/models/blunder-trees.json"), "utf8")) as Trees;
  const soundings = ELOS.map((elo) => ({
    elo,
    logit: riskLogit(trees, riskFeatures(FEN, { elo, opponentElo: elo, ...GAME })),
  }));

  return (
    <div className="flex flex-1 flex-col">
      <HomeChart fen={FEN} soundings={soundings} />
      {/* The page carries on below the seabed */}
      <div className="flex-1 bg-[var(--land)]">
        <div className="mx-auto grid max-w-6xl gap-x-14 gap-y-10 px-4 pb-16 pt-10 md:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
          <ul>
            {places.map((p) => (
              <li key={p.href} className="border-t border-[var(--fg)]/30 last:border-b">
                <Link href={p.href} className="grid gap-x-6 py-4 hover:bg-[var(--hover)] sm:grid-cols-[8rem_1fr] sm:items-baseline">
                  <span className="font-[family-name:var(--font-display)] text-2xl font-medium">{p.title}</span>
                  <span className="leading-snug">{p.body}</span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="leading-relaxed">
            <h2 className="font-[family-name:var(--font-display)] text-2xl font-medium">How far to trust the chart</h2>
            <p className="mt-2">
              In a test on games it had never seen, real players blundered in 22% of the positions it calls shallow,
              against 8% of all positions. It still misses about two blunders in three, so keep a lookout in deep water too.
            </p>
            <p className="mt-3">Everything runs on your own computer, and you don&apos;t need an account.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
