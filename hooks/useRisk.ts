/**
 * useRisk — true when players at this level often go wrong in the position the
 * player is looking at. Runs beside the game and never delays a move for long:
 * one small search, then a few milliseconds of arithmetic.
 */
"use client";

import { useEffect, useRef, useState } from "react";
import { moverPerspectiveCp } from "@/lib/coach/detector";
import { ALERT_LOGIT, loadTrees, riskApplies, riskFeatures, riskLogit } from "@/lib/coach/risk";
import { getPlayEngine } from "@/lib/engine/stockfish";

/** Same budget as ml/check_blunder_app.py measured */
const NODES = 100_000;
/** Risky positions come in runs; after an alert, stay quiet for the player's next two turns */
const QUIET_PLIES = 4;

export function useRisk(opts: { fen: string; ply: number; elo: number; enabled: boolean }): boolean {
  const { fen, ply, elo, enabled } = opts;
  const [riskyFen, setRiskyFen] = useState<string | null>(null);
  const lastAlert = useRef<number | null>(null);

  useEffect(() => {
    // A new game or a takeback: the earlier alert no longer counts
    if (lastAlert.current !== null && ply < lastAlert.current) lastAlert.current = null;
    if (!enabled) return;
    let current = true;
    void (async () => {
      try {
        const trees = await loadTrees();
        if (!current) return;
        const engine = getPlayEngine();
        await engine.init();
        const cp = moverPerspectiveCp(await engine.evaluate(fen, { nodes: NODES }), fen, true);
        if (!current || !riskApplies(ply, cp)) return;
        // The app doesn't know the player's rating; the chosen bot's level stands in for it
        const risk = riskLogit(trees, riskFeatures(fen, { elo, opponentElo: elo, ply, cp }));
        const since = lastAlert.current === null ? 0 : ply - lastAlert.current;
        if (risk <= ALERT_LOGIT || (since > 0 && since <= QUIET_PLIES)) return;
        lastAlert.current = ply;
        setRiskyFen(fen);
      } catch (e) {
        console.warn("Blunder risk unavailable", e);
      }
    })();
    return () => {
      current = false;
    };
  }, [fen, ply, elo, enabled]);

  return enabled && riskyFen === fen;
}
