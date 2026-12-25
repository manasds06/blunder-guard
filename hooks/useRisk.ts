/**
 * useRisk — how tricky each of the player's turns is for players at this level.
 * Runs beside the game and never delays a move for long: one small search for
 * the current position, then a few milliseconds of arithmetic.
 */
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { moverPerspectiveCp } from "@/lib/coach/detector";
import {
  ALERT_LOGIT, loadTrees, riskApplies, riskFeatures, riskLogit, type Trees,
} from "@/lib/coach/risk";
import { getPlayEngine } from "@/lib/engine/stockfish";
import type { Evaluation } from "@/lib/engine/types";

/** Same budget as ml/check_blunder_app.py measured */
const NODES = 100_000;
/** Risky positions come in runs; after an alert, stay quiet for the player's next two turns */
const QUIET_PLIES = 4;

/** One of the player's turns. `logit` is null where the model has nothing to say. */
export type Reading = { ply: number; logit: number | null };
export type Turn = { ply: number; fen: string; evaluation: Evaluation };

/** First reading wins, so a turn's depth doesn't shift once the coach has judged it */
function useReader(elo: number) {
  const [trees, setTrees] = useState<Trees | null>(null);
  useEffect(() => {
    let current = true;
    loadTrees()
      .then((t) => current && setTrees(t))
      .catch((e) => console.warn("Blunder risk unavailable", e));
    return () => {
      current = false;
    };
  }, []);

  return useMemo(() => {
    if (!trees) return null;
    const seen = new Map<string, number | null>();
    return ({ ply, fen, evaluation }: Turn): number | null => {
      const key = `${ply} ${fen}`;
      if (!seen.has(key)) {
        const cp = moverPerspectiveCp(evaluation, fen, true);
        seen.set(
          key,
          // The app doesn't know the player's rating, so one level stands in for both sides
          riskApplies(ply, cp) ? riskLogit(trees, riskFeatures(fen, { elo, opponentElo: elo, ply, cp })) : null,
        );
      }
      return seen.get(key)!;
    };
  }, [trees, elo]);
}

/** Readings for turns that were already evaluated, for example a finished game. */
export function useReadings(turns: Turn[], elo: number): Reading[] {
  const read = useReader(elo);
  return useMemo(() => (read ? turns.map((t) => ({ ply: t.ply, logit: read(t) })) : []), [read, turns]);
}

export function useRisk(opts: { fen: string; ply: number; elo: number; enabled: boolean; past: Turn[] }): {
  /** Players at this level often go wrong here: worth interrupting for */
  risky: boolean;
  /** Earlier turns, then the current one once it has been read */
  readings: Reading[];
} {
  const { fen, ply, elo, enabled, past } = opts;
  const read = useReader(elo);
  const [now, setNow] = useState<(Reading & { fen: string; alert: boolean }) | null>(null);
  const lastAlert = useRef<number | null>(null);

  useEffect(() => {
    // A new game or a takeback: the earlier alert no longer counts
    if (lastAlert.current !== null && ply < lastAlert.current) lastAlert.current = null;
    if (!enabled || !read) return;
    let current = true;
    void (async () => {
      try {
        const engine = getPlayEngine();
        await engine.init();
        const evaluation = await engine.evaluate(fen, { nodes: NODES });
        if (!current) return;
        const logit = read({ ply, fen, evaluation });
        const since = lastAlert.current === null ? 0 : ply - lastAlert.current;
        const alert = logit !== null && logit > ALERT_LOGIT && !(since > 0 && since <= QUIET_PLIES);
        if (alert) lastAlert.current = ply;
        setNow({ ply, fen, logit, alert });
      } catch (e) {
        console.warn("Blunder risk unavailable", e);
      }
    })();
    return () => {
      current = false;
    };
  }, [fen, ply, enabled, read]);

  const live = enabled && now?.fen === fen && now.ply === ply ? now : null;
  const readings = useMemo(() => {
    const before = read ? past.filter((t) => t.ply < ply).map((t) => ({ ply: t.ply, logit: read(t) })) : [];
    return live ? [...before, { ply: live.ply, logit: live.logit }] : before;
  }, [read, past, ply, live]);

  return { risky: live?.alert ?? false, readings };
}
