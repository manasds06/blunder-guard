"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Chessboard, type PieceDropHandlerArgs } from "react-chessboard";
import { PromotionPicker } from "@/components/PromotionPicker";
import { useTapToMove } from "@/components/useTapToMove";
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

  const onDrop = useCallback(
    ({ sourceSquare, targetSquare }: PieceDropHandlerArgs) =>
      targetSquare ? attempt(sourceSquare, targetSquare) : false,
    [attempt],
  );
  const canMove = phase === "playing" && solversTurn;
  const { tapStyles, onSquareClick } = useTapToMove({ fen, enabled: canMove, onMove: attempt });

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

  const boardOptions = useMemo(
    () => ({
      id: "puzzle-board",
      position: fen,
      boardOrientation: orientation as "white" | "black",
      allowDragging: canMove,
      squareStyles: tapStyles,
      onSquareClick,
      darkSquareStyle: { backgroundColor: "#3d3d47" },
      lightSquareStyle: { backgroundColor: "#8a8a96" },
      darkSquareNotationStyle: { color: "#8a8a96", fontSize: "11px" },
      lightSquareNotationStyle: { color: "#3d3d47", fontSize: "11px" },
      boardStyle: {
        borderRadius: "8px",
        overflow: "hidden",
        border: "1px solid var(--border-strong)",
        width: "100%",
        maxWidth: "520px",
      },
      onPieceDrop: onDrop,
    }),
    [fen, orientation, canMove, onDrop, tapStyles, onSquareClick],
  );

  function toggleTheme(t: string) {
    setThemeFilter((prev) =>
      prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t],
    );
  }

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-6 lg:grid-cols-[1fr_280px]">
      <div className="flex flex-col items-center gap-4">
        <div className="grid w-full max-w-[520px] grid-cols-4 gap-px overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--border)]">
          {[
            {
              label: "rating",
              value: String(rating),
              testId: "puzzle-rating",
            },
            { label: "streak", value: String(sessionStreak) },
            { label: "daily", value: `${dailyCount}/${dailyGoal}` },
            { label: "day streak", value: String(streak) },
          ].map((s) => (
            <div key={s.label} className="bg-[var(--panel)] px-3 py-2">
              <p className="label">{s.label}</p>
              <p
                className="mt-0.5 font-[family-name:var(--font-display)] text-lg font-medium leading-tight"
                data-testid={s.testId}
              >
                {s.value}
              </p>
            </div>
          ))}
        </div>
        <p className="w-full max-w-[520px] text-right font-[family-name:var(--font-mono)] text-[0.6875rem] text-[var(--muted)]">
          {puzzle ? `${orientation} to move` : ""}
        </p>
        <div className="w-full max-w-[520px] aspect-square">
          <Chessboard options={boardOptions} />
        </div>
        <p
          className={`font-[family-name:var(--font-mono)] text-xs ${
            phase === "solved"
              ? "text-[var(--ok)]"
              : phase === "failed"
                ? "text-[var(--danger)]"
                : "text-[var(--muted)]"
          }`}
          data-testid="puzzle-status"
        >
          {phase === "loading" && "loading puzzle…"}
          {phase === "playing" && (solIndex > 0 ? "correct — keep going" : "find the best move")}
          {phase === "solved" && `solved — ${solutionSan}`}
          {phase === "failed" && `${wrongSan} is incorrect — solution: ${solutionSan}`}
          {phase === "empty" && "no puzzles have those themes"}
          {phase === "error" && "couldn't load puzzles — reload the page to try again"}
        </p>
        {(phase === "solved" || phase === "failed") && (
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-primary"
              onClick={next}
              data-testid="next-puzzle"
            >
              Next puzzle
            </button>
            {phase === "failed" && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => void explainFail()}
              >
                Explain
              </button>
            )}
          </div>
        )}
        {explanation && (
          <p className="card max-w-lg p-4 text-sm leading-relaxed text-[var(--fg)]/90">
            {explanation}
          </p>
        )}
      </div>

      <aside className="flex flex-col gap-4">
        <div className="card p-4 text-sm">
          <label className="mb-3 flex cursor-pointer items-center justify-between gap-2">
            <span className="text-[0.8125rem]">Practice (unrated)</span>
            <input
              type="checkbox"
              className="h-3.5 w-3.5 accent-[var(--accent)]"
              checked={practiceMode}
              onChange={(e) => setPracticeMode(e.target.checked)}
            />
          </label>
          <p className="label mb-2">themes</p>
          <div className="flex flex-wrap gap-1.5">
            {themesInPool.map((t) => (
              <button
                key={t}
                type="button"
                className={`rounded-md border px-2 py-1 font-[family-name:var(--font-mono)] text-[0.625rem] transition-colors ${
                  themeFilter.includes(t)
                    ? "border-[var(--accent)]/50 bg-[var(--accent-dim)] text-[var(--accent)]"
                    : "border-[var(--border)] text-[var(--muted)] hover:border-[var(--border-strong)] hover:text-[var(--fg)]"
                }`}
                onClick={() => toggleTheme(t)}
              >
                {t}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn btn-ghost mt-3 w-full text-xs"
            onClick={next}
            disabled={pool.length === 0}
          >
            {phase === "playing" ? "Skip to a new puzzle" : "New puzzle"}
          </button>
        </div>
        {puzzle && (
          <div className="card p-4">
            <p className="label">current puzzle</p>
            <p className="mt-2 font-[family-name:var(--font-mono)] text-xs text-[var(--fg)]/80">
              {puzzle.rating} elo
            </p>
            {/* The theme gives the answer away, so it waits for the attempt */}
            <p className="mt-1 text-xs text-[var(--muted)]">
              {phase === "playing" ? "theme shown after you answer" : puzzle.themes.join(", ")}
            </p>
          </div>
        )}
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
