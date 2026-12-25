"use client";

import { useEffect, useMemo, useState } from "react";
import { MoveList } from "@/components/MoveList";
import { Board } from "@/components/Board";
import { Chess } from "chess.js";
import { ShadowStrip } from "@/components/ShadowStrip";
import { duskOf } from "@/lib/coach/light";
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
      setError("There is no saved game yet. Play one first.");
    }
  }

  // The coach's "Analyze this game" button leads here
  useEffect(() => {
    if (new URLSearchParams(location.search).get("game") !== "last") return;
    const timer = setTimeout(() => void loadLastGame());
    return () => clearTimeout(timer);
    // once, on arrival
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fen = useMemo(() => {
    if (!result || result.moves.length === 0) return "start";
    const move = result.moves[Math.min(cursor, result.moves.length - 1)];
    return move?.fenAfter ?? "start";
  }, [result, cursor]);

  const reading = readings.find((r) => r.ply === turnAt)?.logit ?? null;

  const step = (by: number) => setCursor((c) => Math.max(0, Math.min((result?.moves.length ?? 1) - 1, c + by)));

  return (
    <div className="board-page">
      <div className="flex flex-col items-center gap-3">
        <div className="board-width pt-[5%]">
          <Board
            id="analyze-board"
            fen={fen === "start" ? START_FEN : fen}
            orientation={(result?.userColor ?? color) === "w" ? "white" : "black"}
            dusk={reading === null ? 0 : duskOf(reading)}
            lightsPage
          />
        </div>
        {result && (
          <div className="board-width flex items-center justify-center gap-3">
            <button type="button" className="btn btn-ghost px-4" onClick={() => step(-1)}>Back</button>
            <span className="tabular min-w-32 text-center text-[var(--muted)]">
              Move <span className="text-[var(--fg)]">{cursor + 1}</span> of {result.moves.length}
            </span>
            <button type="button" className="btn btn-ghost px-4" onClick={() => step(1)}>Next</button>
          </div>
        )}
        {result && <EvalGraph result={result} cursor={cursor} onJump={setCursor} />}
      </div>

      <aside className={`flex min-w-0 flex-col gap-6 lg:pt-6 ${result ? "" : "max-[60rem]:order-first"}`}>
        <div>
          <h1 className="text-3xl font-semibold leading-none tracking-[-0.035em]">
            {result ? `${result.accuracy}% accuracy` : "Analyze a game"}
          </h1>
          {!result && (
            <p className="mt-2 leading-snug text-[var(--muted)]">Find your three worst moments and where the game got risky.</p>
          )}
          {keyLesson && <p className="mt-3 leading-relaxed" data-testid="key-lesson">{keyLesson}</p>}
          {result?.warning && (
            <p className="mt-3 font-semibold text-[var(--danger)]" data-testid="pgn-warning">{result.warning}</p>
          )}
        </div>

        {/* Folds away once there is a result to read */}
        <details open={!result} className="group">
          <summary className={result ? "btn btn-ghost" : "hidden"}>Analyze another game</summary>
          <div className="flex flex-col gap-4 group-open:mt-3">
        <textarea
          aria-label="Game in PGN format"
          className="field min-h-28 w-full p-3 text-[0.9375rem] leading-relaxed"
          placeholder="Paste a game here (PGN)…"
          value={pgn}
          onChange={(e) => setPgn(e.target.value)}
          data-testid="pgn-input"
        />
        <div className="flex items-center gap-2">
          <span>I played</span>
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
          </div>
        </details>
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

        {result && result.moves.length > 0 && (
          <>
            <section className="flex flex-col">
              <h2 className="mb-1.5 border-b border-[var(--border-strong)] pb-1.5 text-lg font-semibold">Moves</h2>
              <div className="flex max-h-72 flex-col">
                <MoveList
                  history={result.moves.map((m) => m.san)}
                  viewIndex={cursor}
                  onScrub={setCursor}
                  verdicts={verdicts}
                  risk={new Map(readings.map((r) => [r.ply, r.logit]))}
                  firstMove={firstMove(result.moves[0]!.fenBefore)}
                />
              </div>
            </section>
            <section>
              <h2 className="mb-3 border-b border-[var(--border-strong)] pb-1.5 text-lg font-semibold">Worst moments</h2>
              {result.topMistakes.length === 0 && (
                <p className="text-sm text-[var(--muted)]">None flagged.</p>
              )}
              {result.topMistakes.map((m, idx) => (
                <div
                  key={`${m.san}-${idx}`}
                  className="mb-3"
                >
                  <p>
                    <span className="font-semibold">{m.san}</span>{" "}
                    <span className="text-[var(--danger)]">
                      {m.classification.toLowerCase()}
                    </span>{" "}
                    <span className="text-[var(--muted)]">
                      {(m.swingCp / 100).toFixed(1)}p
                    </span>
                  </p>
                  <p className="text-[var(--muted)]">
                    Best: {uciToSan(m.fenBefore, m.bestMove) ?? "—"}
                    {m.theme !== "none" ? `, ${m.theme.replaceAll("_", " ")}` : ""}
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
            </section>
            <section data-testid="analyze-light">
              <div>
                <h2 className="mb-2 border-b border-[var(--border-strong)] pb-1.5 text-lg font-semibold">Where the sun got low</h2>
                <p className="leading-snug text-[var(--muted)]">
                  One post for each of your turns. The longer its shadow, the more often players at your level blunder there.
                </p>
                <label className="mt-2 flex items-center gap-2">
                  Your rating
                  <select className="field py-1" value={elo} onChange={(e) => setElo(Number(e.target.value))}>
                    {[600, 800, 1000, 1200, 1400, 1600, 1800].map((r) => <option key={r}>{r}</option>)}
                  </select>
                </label>
              </div>
              <div className="pt-3">
                <ShadowStrip readings={readings} verdicts={verdicts} selected={turnAt} onSelect={setCursor} />
              </div>
            </section>
          </>
        )}
      </aside>
    </div>
  );
}

/** A game can start from a set position, with either side to move. */
function firstMove(fen: string) {
  const [, turn, , , , number] = fen.split(" ");
  return { number: Number(number) || 1, blackStarts: turn === "b" };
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
