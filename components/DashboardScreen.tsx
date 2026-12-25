"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { BlunderBars, RatingLine } from "@/components/ProgressCharts";
import { getPuzzleMeta } from "@/lib/puzzles/session";
import { aggregateDashboard, blunderTrend, type DashboardData } from "@/lib/stats/aggregate";

const RESULT: Record<string, string> = { win: "Won", loss: "Lost", draw: "Draw", resigned: "Resigned" };
const SHOWN_GAMES = 24;
const SHOWN_PUZZLES = 100;

type Loaded = { data: DashboardData; puzzleRating: number };

export function DashboardScreen() {
  const [loaded, setLoaded] = useState<Loaded | "failed" | null>(null);

  useEffect(() => {
    (async () => {
      const meta = await getPuzzleMeta();
      setLoaded({ data: await aggregateDashboard(meta.streak), puzzleRating: meta.puzzleRating });
    })().catch((e) => {
      console.warn("Progress unavailable", e);
      setLoaded("failed");
    });
  }, []);

  if (loaded === null) return <p className="p-8 text-[var(--muted)]">Loading your progress…</p>;
  if (loaded === "failed")
    return <Message title="Your progress can’t be read" body="This browser is blocking storage. Allow it for this page, then reload." />;

  const { data, puzzleRating } = loaded;
  const { games, puzzleRatingHistory: puzzles } = data;
  if (games.length === 0 && puzzles.length === 0)
    return (
      <Message title="Your progress will show up here" body="Finish a game or solve a puzzle, and you’ll see whether your blunders are going down.">
        <div className="mt-7 flex flex-wrap gap-3">
          <Link href="/play" className="btn btn-primary px-5 py-2.5">Play a game</Link>
          <Link href="/puzzles" className="btn btn-ghost px-5 py-2.5">Solve puzzles</Link>
        </div>
      </Message>
    );

  const trend = blunderTrend(games);
  const numbers = [
    { label: "Your level", value: data.estimatedStrength ?? "Not known yet" },
    { label: "Games this week", value: data.gamesThisWeek },
    { label: "Puzzle rating", value: puzzleRating },
    { label: "Puzzle days in a row", value: data.puzzleStreak },
  ];

  return (
    <div className="mx-auto grid w-full max-w-[86rem] gap-x-16 gap-y-12 px-4 pb-14 pt-8 min-[60rem]:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex min-w-0 flex-col gap-12">
        <section>
          {trend ? (
            <>
              <h1 className="text-4xl font-semibold leading-none tracking-[-0.04em] sm:text-5xl">
                {trend.now} {trend.now === 1 ? "blunder" : "blunders"} a game
              </h1>
              <p className="mb-6 mt-3 text-lg text-[var(--muted)]">
                {trend.before === null
                  ? `Average of your last ${trend.count === 1 ? "game" : `${trend.count} games`}. This is the number to bring down.`
                  : trend.now < trend.before
                    ? `Average of your last 5 games, down from ${trend.before} in the 5 before.`
                    : trend.now > trend.before
                      ? `Average of your last 5 games, up from ${trend.before} in the 5 before.`
                      : "Average of your last 5 games, the same as the 5 before."}
              </p>
              <BlunderBars games={games.slice(-SHOWN_GAMES)} />
            </>
          ) : (
            <>
              <h1 className="text-4xl font-semibold leading-none tracking-[-0.04em] sm:text-5xl">Your progress</h1>
              <p className="mt-3 text-lg text-[var(--muted)]">Finish a game to see how many blunders you make.</p>
              <Link href="/play" className="btn btn-primary mt-5 px-5 py-2.5">Play a game</Link>
            </>
          )}
        </section>

        <Section title="Puzzle rating">
          {puzzles.length > 1 ? (
            <RatingLine points={puzzles.slice(-SHOWN_PUZZLES)} />
          ) : (
            <p className="text-[var(--muted)]">
              Solve a few <Link href="/puzzles" className="font-semibold text-[var(--fg)] underline underline-offset-4">puzzles</Link> to see your rating move.
            </p>
          )}
        </Section>
      </div>

      <aside className="flex min-w-0 flex-col gap-9">
        <Section title="At a glance">
          <dl className="grid grid-cols-[1fr_auto] gap-y-1">
            {numbers.map((n) => (
              <div key={n.label} className="contents">
                <dt className="text-[var(--muted)]">{n.label}</dt>
                <dd className="tabular text-right font-semibold">{n.value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-[0.9375rem] leading-snug text-[var(--muted)]">
            Your level is the strongest opponent you beat at least half the time, over 3 games or more.
          </p>
        </Section>

        {games.length > 0 && (
          <>
            <Section title="Wins by opponent">
              <ul className="flex flex-col gap-2">
                {data.winRateByElo.map((row) => (
                  <li key={row.elo} className="tabular grid grid-cols-[3rem_1fr_auto] items-center gap-3">
                    <span>{row.elo}</span>
                    <span className="h-2 overflow-hidden rounded-full bg-[var(--border)]" aria-hidden>
                      <span className="block h-full rounded-full bg-[var(--fg)]" style={{ width: `${(100 * row.wins) / row.games}%` }} />
                    </span>
                    <span className="text-[var(--muted)]">{row.wins} of {row.games}</span>
                  </li>
                ))}
              </ul>
            </Section>

            <Section title="Recent games">
              <table className="tabular w-full text-left">
                <thead className="text-[0.9375rem] text-[var(--muted)]">
                  <tr>
                    <th className="pb-1 font-normal">Result</th>
                    <th className="pb-1 font-normal">Opponent</th>
                    <th className="pb-1 text-right font-normal">Blunders</th>
                  </tr>
                </thead>
                <tbody>
                  {games.slice(-6).toReversed().map((g) => (
                    <tr key={g.id}>
                      <td className="py-1 font-semibold">{RESULT[g.result] ?? g.result}</td>
                      <td className="py-1">{g.botElo}</td>
                      <td className="py-1 text-right">{g.blunders}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          </>
        )}
      </aside>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 border-b border-[var(--border-strong)] pb-1.5 text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Message({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[86rem] px-4 pt-[16svh]">
      <h1 className="max-w-[16ch] text-4xl font-semibold leading-none tracking-[-0.04em] sm:text-5xl">{title}</h1>
      <p className="mt-4 max-w-[46ch] text-lg leading-relaxed text-[var(--muted)]">{body}</p>
      {children}
    </div>
  );
}
