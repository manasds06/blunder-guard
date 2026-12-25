"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Board } from "@/components/Board";
import { PromotionPicker } from "@/components/PromotionPicker";
import { isLegalMove, isPromotion, playUci, type PromotionPiece } from "@/lib/chess/moves";
import { CURATED_THEMES, type PuzzleRecord } from "@/lib/puzzles/bank";
import { isSolution } from "@/lib/puzzles/progress";
import { getPuzzleMeta, recordAttempt, selectPuzzle } from "@/lib/puzzles/session";
import { explainMistake } from "@/lib/coach/explainer";
import { uciToSan } from "@/lib/coach/templates";
import type { MistakeReport } from "@/lib/coach/detector";
import { loadSettings } from "@/lib/storage/local";

type Phase = "loading" | "playing" | "failed" | "solved" | "empty" | "error";

/** Pause before the opponent's reply, so both moves can be seen. */
const REPLY_MS = 350;

/** "mateIn2" becomes "Mate in 2" */
function themeName(theme: string): string {
  const words = theme.replace(/([A-Z0-9])/g, " $1").toLowerCase();
  return words[0]!.toUpperCase() + words.slice(1);
}

export function PuzzleScreen() {
  const [pool, setPool] = useState<PuzzleRecord[]>([]);
  const [puzzle, setPuzzle] = useState<PuzzleRecord | null>(null);
  const [fen, setFen] = useState(() => new Chess().fen());
  /** Index into the solution of the solver's next move */
  const [solIndex, setSolIndex] = useState(0);
  const [phase, setPhase] = useState<Phase>("loading");
  const [streak, setStreak] = useState(0);
  const [rating, setRating] = useState(600);
  const [dailyCount, setDailyCount] = useState(0);
  const [dailyGoal, setDailyGoal] = useState(10);
  const [practiceMode, setPracticeMode] = useState(false);
  const [themeFilter, setThemeFilter] = useState<string[]>([]);
  const [explanation, setExplanation] = useState<string>();
  const [sessionStreak, setSessionStreak] = useState(0);
  const [wrongSan, setWrongSan] = useState<string>();
  const [promoting, setPromoting] = useState<{ from: string; to: string } | null>(null);
  /** The pending opponent reply; cleared when another puzzle starts */
  const replyTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const solution = useMemo(() => puzzle?.moves.split(" ") ?? [], [puzzle]);
  const orientation = puzzle?.fen.split(" ")[1] === "b" ? "black" : "white";
  const solversTurn = fen.split(" ")[1] === orientation[0];

  const showMeta = useCallback((meta: Awaited<ReturnType<typeof getPuzzleMeta>>) => {
    setRating(meta.puzzleRating);
    setDailyCount(meta.dailyCount);
    setDailyGoal(meta.dailyGoal);
    setStreak(meta.streak);
  }, []);

  const startPuzzle = useCallback(
    async (puzzles: PuzzleRecord[], userRating: number, themes: string[] = []) => {
      clearTimeout(replyTimer.current);
      const selected = await selectPuzzle({ puzzles, userRating, themes });
      setExplanation(undefined);
      setWrongSan(undefined);
      setPromoting(null);
      if (!selected) {
        setPuzzle(null);
        setPhase("empty");
        return;
      }
      setPuzzle(selected);
      setFen(selected.fen);
      setSolIndex(0);
      setPhase("playing");
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const meta = await getPuzzleMeta();
        const res = await fetch("/api/puzzles");
        if (!res.ok) throw new Error(`puzzles: ${res.status}`);
        const data = (await res.json()) as { puzzles: PuzzleRecord[] };
        if (cancelled) return;
        showMeta(meta);
        setPool(data.puzzles);
        await startPuzzle(data.puzzles, meta.puzzleRating);
      } catch (e) {
        console.error("Could not load puzzles", e);
        if (!cancelled) setPhase("error");
      }
    })();
    return () => {
      cancelled = true;
      clearTimeout(replyTimer.current);
    };
  }, [showMeta, startPuzzle]);

  const finish = useCallback(
    async (p: PuzzleRecord, solved: boolean) => {
      setPhase(solved ? "solved" : "failed");
      setSessionStreak((s) => (solved ? s + 1 : 0));
      showMeta(await recordAttempt(p, solved, practiceMode));
    },
    [practiceMode, showMeta],
  );

  const attempt = useCallback(
    (from: string, to: string, promotion?: PromotionPiece): boolean => {
      const expected = solution[solIndex];
      if (phase !== "playing" || !puzzle || !expected || !solversTurn) return false;
      if (!isLegalMove(fen, from, to)) return false;
      if (!promotion && isPromotion(fen, from, to)) {
        setPromoting({ from, to });
        return false;
      }
      const played = from + to + (promotion ?? "");
      const chess = new Chess(fen);

      if (!isSolution(fen, expected, played)) {
        setWrongSan(playUci(chess, played).san);
        // Show the position after the whole solution
        const end = new Chess(puzzle.fen);
        for (const uci of solution) playUci(end, uci);
        setFen(end.fen());
        void finish(puzzle, false);
        return false;
      }

      playUci(chess, played);
      setFen(chess.fen());
      const reply = solution[solIndex + 1];
      if (!reply || chess.isGameOver()) {
        void finish(puzzle, true);
        return true;
      }
      replyTimer.current = setTimeout(() => {
        playUci(chess, reply);
        setFen(chess.fen());
        setSolIndex(solIndex + 2);
      }, REPLY_MS);
      return true;
    },
    [fen, finish, phase, puzzle, solIndex, solution, solversTurn],
  );

  const canMove = phase === "playing" && solversTurn;

  const next = useCallback(() => {
    void startPuzzle(pool, rating, themeFilter);
  }, [pool, rating, startPuzzle, themeFilter]);

  const solutionSan = useMemo(() => {
    if (!puzzle) return "";
    const chess = new Chess(puzzle.fen);
    return solution.map((uci) => playUci(chess, uci).san).join(" ");
  }, [puzzle, solution]);
  const themesInPool = useMemo(
    () => CURATED_THEMES.filter((t) => pool.some((p) => p.themes.includes(t))),
    [pool],
  );

  const explainFail = useCallback(async () => {
    if (!puzzle || !wrongSan) return;
    const best = solution[0]!;
    const mate = puzzle.themes.some((t) => t.startsWith("mateIn"));
    const report: MistakeReport = {
      classification: "MISTAKE",
      swingCp: -200,
      theme: mate ? "missed_mate" : puzzle.themes.includes("hangingPiece") ? "missed_capture" : "none",
      bestMove: best,
      bestLine: solution,
      evalBefore: { bestLine: solution, depth: 1 },
      evalAfter: { bestLine: [], depth: 1 },
      san: wrongSan,
      fenBefore: puzzle.fen,
      fenAfter: puzzle.fen,
    };
    // Coach text compares two moves in one position, so it only fits a miss
    // on the first move; later on, name the move that was needed instead.
    if (solIndex > 0) {
      const chess = new Chess(puzzle.fen);
      for (const uci of solution.slice(0, solIndex)) playUci(chess, uci);
      setExplanation(
        `You found the start of it. After ${chess.history().join(" ")}, the move was ${uciToSan(chess.fen(), solution[solIndex]!)}, not ${wrongSan}. Look for the follow-up before you play the first move.`,
      );
      return;
    }
    const result = await explainMistake(report, await loadSettings());
    setExplanation(result.text);
  }, [puzzle, solIndex, solution, wrongSan]);

  function toggleTheme(t: string) {
    setThemeFilter((prev) =>
      prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t],
    );
  }

  const answered = phase === "solved" || phase === "failed";
  const title = {
    loading: "Puzzles", empty: "No puzzle found", error: "Puzzles", solved: "Solved", failed: "Not this time",
    playing: orientation === "white" ? "White to move" : "Black to move",
  }[phase];

  return (
    <div className="board-page">
      <div className="board-width mx-auto pt-[5%]">
        <Board id="puzzle-board" fen={fen} orientation={orientation} movable={canMove} onMove={attempt} />
      </div>

      <aside className="flex min-w-0 flex-col gap-7 lg:pt-6">
        <section className="min-h-[9rem]">
          <h1
            className={`text-3xl font-semibold leading-none tracking-[-0.035em] ${
              phase === "solved" ? "text-[var(--ok)]" : phase === "failed" ? "text-[var(--danger)]" : ""
            }`}
          >
            {title}
          </h1>
          <p className="mt-2 leading-snug first-letter:uppercase" role="status" data-testid="puzzle-status">
            {phase === "loading" && "loading puzzle…"}
            {phase === "playing" && (solIndex > 0 ? "correct — keep going" : "find the best move")}
            {phase === "solved" && `solved — ${solutionSan}`}
            {phase === "failed" && `${wrongSan} is incorrect — solution: ${solutionSan}`}
            {phase === "empty" && "no puzzles have those themes"}
            {phase === "error" && "couldn't load puzzles — reload the page to try again"}
          </p>
          {explanation && <p className="card mt-4 p-4 leading-relaxed">{explanation}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            {answered ? (
              <button type="button" className="btn btn-primary" onClick={next} data-testid="next-puzzle">
                Next puzzle
              </button>
            ) : (
              <button type="button" className="btn btn-ghost" onClick={next} disabled={pool.length === 0}>
                Skip this puzzle
              </button>
            )}
            {phase === "failed" && !explanation && (
              <button type="button" className="btn btn-ghost" onClick={() => void explainFail()}>
                Explain
              </button>
            )}
          </div>
          {/* The theme gives the answer away, so it waits for the attempt */}
          {answered && puzzle && (
            <p className="mt-3 text-[0.9375rem] text-[var(--muted)]">
              Rated {puzzle.rating}. {puzzle.themes.map(themeName).join(", ")}
            </p>
          )}
        </section>

        <section>
          <h2 className="mb-2 border-b border-[var(--border-strong)] pb-1.5 text-lg font-semibold">Your progress</h2>
          <dl className="grid grid-cols-[1fr_auto] gap-y-1">
            {[
              { label: "Puzzle rating", value: String(rating), testId: "puzzle-rating" },
              { label: "Solved in a row", value: String(sessionStreak) },
              { label: "Today", value: `${dailyCount} of ${dailyGoal}` },
              { label: "Days in a row", value: String(streak) },
            ].map((row) => (
              <div key={row.label} className="contents">
                <dt className="text-[var(--muted)]">{row.label}</dt>
                <dd className="tabular text-right font-semibold" data-testid={row.testId}>{row.value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section>
          <h2 className="mb-3 border-b border-[var(--border-strong)] pb-1.5 text-lg font-semibold">Next puzzles</h2>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Themes">
            {themesInPool.map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={themeFilter.includes(t)}
                className="btn btn-ghost px-2.5 py-1 font-medium"
                onClick={() => toggleTheme(t)}
              >
                {themeName(t)}
              </button>
            ))}
          </div>
          <label className="mt-4 flex cursor-pointer items-center justify-between gap-2">
            Practice without changing my rating
            <input
              type="checkbox"
              className="h-5 w-5 accent-[var(--accent)]"
              checked={practiceMode}
              onChange={(e) => setPracticeMode(e.target.checked)}
            />
          </label>
        </section>
      </aside>

      <PromotionPicker
        open={promoting !== null}
        onCancel={() => setPromoting(null)}
        onPick={(piece) => {
          if (promoting) attempt(promoting.from, promoting.to, piece);
          setPromoting(null);
        }}
      />
    </div>
  );
}
