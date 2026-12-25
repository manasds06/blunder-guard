"use client";

import { useMemo, useState } from "react";
import { HeatBoard } from "@/components/HeatBoard";
import { boardTheme } from "@/lib/ui/board";
import { Chess } from "chess.js";
import { Chessboard } from "react-chessboard";
import { HeatStrip } from "@/components/HeatStrip";
import { useReadings, type Turn } from "@/hooks/useRisk";
import { analyzeGame, clampEvalCp } from "@/lib/analysis/analyzer";
import type { AnalysisResult } from "@/lib/analysis/types";
import { explainMistake } from "@/lib/coach/explainer";
import { uciToSan } from "@/lib/coach/templates";
import { loadLastGame as loadSavedGame, loadSettings } from "@/lib/storage/local";

const START_FEN = new Chess().fen();

const SAMPLE_PGN = `[Event "Sample"]
[Result "1-0"]

1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0`;

export function AnalyzeScreen() {
  const [pgn, setPgn] = useState("");
  const [color, setColor] = useState<"w" | "b">("w");
  const [progress, setProgress] = useState({ i: 0, n: 0 });
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState<string>();
  const [cursor, setCursor] = useState(0);
  const [explanations, setExplanations] = useState<Record<number, string>>({});
  const [keyLesson, setKeyLesson] = useState<string>();
  const [elo, setElo] = useState(1000);
  const turns = useMemo<Turn[]>(
    () => (result?.moves ?? []).flatMap((m) =>
      m.report ? [{ ply: m.ply, fen: m.fenBefore, evaluation: m.report.evalBefore }] : [],
    ),
    [result],
  );
  const readings = useReadings(turns, elo);
  const verdicts = Object.fromEntries(
    (result?.moves ?? []).flatMap((m) => (m.classification ? [[m.ply, m.classification]] : [])),
  );
  // On the opponent's moves, your last turn stays selected
  const turnAt = turns.filter((t) => t.ply <= cursor).at(-1)?.ply ?? turns[0]?.ply;

  async function runAnalysis(sourcePgn: string, side: "w" | "b") {
    setRunning(true);
    setProgress({ i: 0, n: 0 });
    setError(undefined);
    setResult(null);
    setKeyLesson(undefined);
    setExplanations({});
    try {
      const res = await analyzeGame(sourcePgn, (i, n) => setProgress({ i, n }), side);
      setResult(res);
      setCursor(Math.max(0, res.moves.length - 1));

      // Key lesson from top mistake via coach API
      if (res.topMistakes[0]) {
        const settings = await loadSettings();
        const explained = await explainMistake(res.topMistakes[0], settings);
        setKeyLesson(explained.text);
      } else {
        setKeyLesson("No major mistakes found — nice game.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Analysis failed");
    } finally {
      setRunning(false);
    }
  }

  async function loadLastGame() {
    const g = await loadSavedGame();
    if (g?.pgn) {
      setPgn(g.pgn);
      setColor(g.playerColor);
      await runAnalysis(g.pgn, g.playerColor);
    } else {
      setError("No saved in-app game found. Play one on /play first.");
    }
  }

  const fen = useMemo(() => {
    if (!result || result.moves.length === 0) return "start";
    const move = result.moves[Math.min(cursor, result.moves.length - 1)];
    return move?.fenAfter ?? "start";
  }, [result, cursor]);

  const boardOptions = useMemo(
    () => ({
      id: "analyze-board",
      position: fen === "start" ? undefined : fen,
      boardOrientation: ((result?.userColor ?? color) === "w" ? "white" : "black") as "white" | "black",
      ...boardTheme,
      allowDragging: false,
    }),
    [fen, result, color],
  );

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
      <div className="flex flex-col gap-4">
        <div>
          <h1 className="mt-1 text-4xl font-bold tracking-[-0.035em]">
            Analyze
          </h1>
        </div>
        <textarea
          className="field min-h-32 w-full bg-[var(--panel)] p-3 tabular text-sm leading-relaxed"
          placeholder="Paste a PGN here…"
          value={pgn}
          onChange={(e) => setPgn(e.target.value)}
          data-testid="pgn-input"
        />
        <div className="flex items-center gap-2 text-sm">
          <span className="label">I played</span>
          <div role="radiogroup" aria-label="side you played" className="flex gap-1" data-testid="analyze-color">
            {(["w", "b"] as const).map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={color === c}
                disabled={running}
                className={`btn px-3 py-1 ${color === c ? "btn-primary" : "btn-ghost"}`}
                onClick={() => setColor(c)}
              >
                {c === "w" ? "White" : "Black"}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-primary"
            disabled={running || !pgn.trim()}
            onClick={() => void runAnalysis(pgn, color)}
            data-testid="analyze-btn"
          >
            {running ? `Analyzing ${progress.i}/${progress.n}…` : "Analyze"}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={running}
            onClick={() => void loadLastGame()}
          >
            Analyze my last game
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={running}
            onClick={() => {
              setPgn(SAMPLE_PGN);
            }}
          >
            Load sample
          </button>
        </div>
        {result?.warning && (
          <p className="text-sm text-[var(--accent)]" data-testid="pgn-warning">
            {result.warning}
          </p>
        )}
        {error && <p className="text-sm text-[var(--danger)]">{error}</p>}
        {running && (
          <div className="h-1 overflow-hidden rounded-full bg-[var(--border)]">
            <div
              className="h-full bg-[var(--accent)] transition-all"
              style={{
                width: progress.n
                  ? `${(100 * progress.i) / progress.n}%`
                  : "5%",
              }}
            />
          </div>
        )}

        {keyLesson && (
          <div
            className="card p-4"
          >
            <p className="label text-[var(--accent)]">one key lesson</p>
            <p className="mt-2 text-sm leading-relaxed">{keyLesson}</p>
          </div>
        )}

        <div className="flex flex-col items-center gap-3">
          <div className="board-width">
          <HeatBoard fen={fen === "start" ? START_FEN : fen} orientation={(result?.userColor ?? color) === "w" ? "white" : "black"}>
            <Chessboard options={boardOptions} />
          </HeatBoard>
        </div>
          {result && (
            <div className="flex items-center gap-3 tabular text-sm">
              <button
                type="button"
                className="btn btn-ghost px-2.5 py-1"
                onClick={() => setCursor((c) => Math.max(0, c - 1))}
              >
                ←
              </button>
              <span className="text-[var(--muted)]">
                move{" "}
                <span className="text-[var(--fg)]">
                  {cursor + 1}/{result.moves.length}
                </span>{" "}
                · accuracy{" "}
                <span className="text-[var(--fg)]">{result.accuracy}%</span>
              </span>
              <button
                type="button"
                className="btn btn-ghost px-2.5 py-1"
                onClick={() =>
                  setCursor((c) =>
                    Math.min((result?.moves.length ?? 1) - 1, c + 1),
                  )
                }
              >
                →
              </button>
            </div>
          )}
          {result && <EvalGraph result={result} cursor={cursor} onJump={setCursor} />}
        </div>
      </div>

      <aside className="flex flex-col gap-4">
        {result && (
          <>
            <section className="card overflow-hidden" data-testid="analyze-heat">
              <div className="px-4 pb-2 pt-3">
                <h2 className="text-xl font-bold leading-tight">Where it got hot</h2>
                <p className="text-sm text-[var(--muted)]">
                  One bar for each of your turns. Orange and yellow mark positions where players at your level often blunder.
                </p>
                <label className="mt-2 flex items-center gap-2 text-sm">
                  Your rating
                  <select className="field py-1" value={elo} onChange={(e) => setElo(Number(e.target.value))}>
                    {[600, 800, 1000, 1200, 1400, 1600, 1800].map((r) => <option key={r}>{r}</option>)}
                  </select>
                </label>
              </div>
              <div className="px-4 pb-4 pt-2">
                <HeatStrip readings={readings} verdicts={verdicts} selected={turnAt} onSelect={setCursor} />
              </div>
            </section>
            <div className="card p-4">
              <p className="label mb-3">top mistakes</p>
              {result.topMistakes.length === 0 && (
                <p className="text-sm text-[var(--muted)]">None flagged.</p>
              )}
              {result.topMistakes.map((m, idx) => (
                <div
                  key={`${m.san}-${idx}`}
                  className="mb-3 border-b border-[var(--border)] pb-3 text-sm last:mb-0 last:border-0 last:pb-0"
                >
                  <p className="tabular text-sm">
                    <span className="text-[var(--fg)]">{m.san}</span>{" "}
                    <span className="text-[var(--danger)]">
                      {m.classification.toLowerCase()}
                    </span>{" "}
                    <span className="text-[var(--muted)]">
                      {(m.swingCp / 100).toFixed(1)}p
                    </span>
                  </p>
                  <p className="mt-1 text-sm text-[var(--muted)]">
                    Best: {uciToSan(m.fenBefore, m.bestMove) ?? "—"}
                    {m.theme !== "none" ? ` · ${m.theme.replaceAll("_", " ")}` : ""}
                  </p>
                  <button
                    type="button"
                    className="mt-1.5 tabular text-[0.9375rem] text-[var(--accent)] hover:underline"
                    onClick={() => {
                      void (async () => {
                        const settings = await loadSettings();
                        const ex = await explainMistake(m, settings);
                        setExplanations((prev) => ({ ...prev, [idx]: ex.text }));
                      })();
                    }}
                  >
                    Explain
                  </button>
                  {explanations[idx] && (
                    <p className="mt-2 text-sm leading-relaxed text-[var(--fg)]/85">
                      {explanations[idx]}
                    </p>
                  )}
                </div>
              ))}
            </div>
            <div className="card max-h-80 overflow-y-auto p-3 tabular text-sm leading-relaxed">
              {result.moves.map((m) => (
                <button
                  key={m.ply}
                  type="button"
                  className={`mr-1 inline-block rounded px-1 transition-colors ${
                    cursor === m.ply
                      ? "bg-[var(--accent)] text-[var(--bg)]"
                      : "hover:bg-[var(--hover)]"
                  }`}
                  onClick={() => setCursor(m.ply)}
                >
                  {moveNumber(m.fenBefore, m.ply)}
                  {m.san}
                  {m.classification === "BLUNDER"
                    ? "??"
                    : m.classification === "MISTAKE"
                      ? "?"
                      : m.classification === "INACCURACY"
                        ? "?!"
                        : ""}
                </button>
              ))}
            </div>
          </>
        )}
      </aside>
    </div>
  );
}

/** "12." before White's moves, and "12..." if the game starts with Black to move. */
function moveNumber(fenBefore: string, ply: number): string {
  const [, turn, , , , num] = fenBefore.split(" ");
  if (turn === "w") return `${num}.`;
  return ply === 0 ? `${num}...` : "";
}

function EvalGraph({
  result,
  cursor,
  onJump,
}: {
  result: AnalysisResult;
  cursor: number;
  onJump: (i: number) => void;
}) {
  const w = 400;
  const h = 120;
  const pts = result.moves.map((m, i) => {
    const x = (i / Math.max(1, result.moves.length - 1)) * w;
    const y = h / 2 - (clampEvalCp(m.evalCpWhite) / 500) * (h / 2 - 4);
    return `${x},${y}`;
  });
  const cursorX =
    (cursor / Math.max(1, result.moves.length - 1)) * w;

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="board-width cursor-crosshair rounded-md border border-[var(--border)] bg-[var(--panel)]"
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const idx = Math.round((x / rect.width) * (result.moves.length - 1));
        onJump(Math.max(0, Math.min(result.moves.length - 1, idx)));
      }}
      data-testid="eval-graph"
    >
      <line x1={0} y1={h / 2} x2={w} y2={h / 2} stroke="var(--border-strong)" />
      <polyline
        fill="none"
        stroke="var(--accent)"
        strokeWidth={1.5}
        points={pts.join(" ")}
      />
      <line
        x1={cursorX}
        y1={0}
        x2={cursorX}
        y2={h}
        stroke="var(--fg)"
        strokeDasharray="3"
      />
    </svg>
  );
}
