/**
 * useCoach — classifies each user move, then auto-explains via LLM (or templates).
 * Pattern: side-effect hook; never blocks the bot's reply.
 *
 * Verdicts are stored under the exact line of moves they were given for, and
 * the feed is DERIVED from the current game. A takeback or new game therefore
 * drops stale verdicts by itself: their line is no longer part of the game.
 */
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { analyzeUserMove, type MistakeReport } from "@/lib/coach/detector";
import { explainMistake } from "@/lib/coach/explainer";
import { getPlayEngine } from "@/lib/engine/stockfish";
import { loadSettings } from "@/lib/storage/local";
import type { PlayerColor } from "@/hooks/useChessGame";

export type CoachFeedItem = {
  ply: number;
  report: MistakeReport;
  explanation?: string;
  explaining?: boolean;
};

const lineKey = (history: string[], ply: number) => history.slice(0, ply + 1).join(" ");

export function useCoach(opts: {
  history: string[];
  playerColor: PlayerColor;
  enabled: boolean;
  gameOver: boolean;
}) {
  const { history, playerColor, enabled, gameOver } = opts;
  const [verdicts, setVerdicts] = useState<Record<string, CoachFeedItem>>({});
  /** Line of the verdict the player clicked; null = follow the newest */
  const [selected, setSelected] = useState<string | null>(null);
  const started = useRef(new Set<string>());

  const userLines = useMemo(() => {
    const first = playerColor === "w" ? 0 : 1;
    const out: { ply: number; line: string }[] = [];
    for (let ply = first; ply < history.length; ply += 2) {
      out.push({ ply, line: lineKey(history, ply) });
    }
    return out;
  }, [history, playerColor]);

  useEffect(() => {
    if (!enabled) return;

    async function judge(ply: number, line: string) {
      const chess = new Chess();
      for (const san of history.slice(0, ply)) chess.move(san);
      const engine = getPlayEngine();
      await engine.init();
      const report = await analyzeUserMove(engine, chess.fen(), history[ply]!, 12);
      setVerdicts((prev) => ({ ...prev, [line]: { ply, report, explaining: true } }));
      setSelected(null);
      const result = await explainMistake(report, await loadSettings());
      setVerdicts((prev) => ({
        ...prev,
        [line]: { ply, report, explaining: false, explanation: result.text },
      }));
    }

    for (const { ply, line } of userLines) {
      if (started.current.has(line)) continue;
      started.current.add(line);
      judge(ply, line).catch((e) => {
        console.error("Coach analyze failed", e);
        started.current.delete(line); // try again on the next move
      });
    }
  }, [enabled, history, userLines]);

  const items = useMemo(
    () => userLines.flatMap(({ line }) => verdicts[line] ?? []),
    [userLines, verdicts],
  );

  /** The move being talked about: the one the player clicked, else their last one */
  const picked = userLines.find((u) => u.line === selected);
  const shown = picked ?? userLines.at(-1);
  const current = shown && { ...shown, san: history[shown.ply]!, item: verdicts[shown.line] };

  const count = (c: string) => items.filter((i) => i.report.classification === c).length;
  const summary = {
    blunders: count("BLUNDER"),
    mistakes: count("MISTAKE"),
    inaccuracies: count("INACCURACY"),
    best: count("BEST"),
  };

  const worst = items
    .filter((i) => ["BLUNDER", "MISTAKE"].includes(i.report.classification))
    .sort((a, b) => a.report.swingCp - b.report.swingCp)[0];
  /** Every one of the player's moves has a verdict */
  const settled = items.length === userLines.length;
  let biggestLesson: string | undefined;
  if (gameOver && settled && items.length > 0) {
    biggestLesson = worst
      ? worst.explanation
      : "Solid game — no big mistakes. Keep running the Blunder Check.";
  }

  return {
    items,
    summary,
    settled,
    biggestLesson,
    current,
    /** True while the player looks back at a move they clicked */
    looksBack: picked !== undefined,
    /** A half-move to talk about, or null to follow the game */
    select: (ply: number | null) => setSelected(ply === null ? null : lineKey(history, ply)),
  };
}
