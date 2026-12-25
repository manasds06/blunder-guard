/**
 * useChessGame — custom hook owning chess.js state.
 * Pattern: stateful domain hook — keeps board UI dumb; all rules live here.
 */
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess, type Square } from "chess.js";
import { getBotLevel } from "@/lib/engine/botLevels";
import { OnnxBotProvider } from "@/lib/engine/onnx-bot";
import { getPlayEngine } from "@/lib/engine/stockfish";
import {
  getPersonality,
  PersonalityWrapper,
  randomOneLiner,
  type Personality,
} from "@/lib/engine/personalities";
import type { EngineProvider } from "@/lib/engine/provider";
import type { PromotionPiece } from "@/lib/chess/moves";
import { loadCurrentGame, saveCurrentGame } from "@/lib/storage/local";

export type PlayerColor = "w" | "b";

export type GameStatus =
  | "idle"
  | "playing"
  | "thinking"
  | "checkmate"
  | "stalemate"
  | "draw"
  | "resigned";

/** "stockfish" = tuned Stockfish levels; "human" = the model trained on real games */
export type BotStyle = "stockfish" | "human";

export type UseChessGameOptions = {
  botElo?: number;
  playerColor?: PlayerColor;
  personalityId?: string | null;
  botStyle?: BotStyle;
};

function detectStatus(chess: Chess, resigned = false): GameStatus {
  if (resigned) return "resigned";
  if (chess.isCheckmate()) return "checkmate";
  if (chess.isStalemate()) return "stalemate";
  if (chess.isDraw() || chess.isThreefoldRepetition() || chess.isInsufficientMaterial()) {
    return "draw";
  }
  return "playing";
}

const newGameId = () => `game-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

/** Give up on the bot after this many failures in a row, instead of looping. */
const MAX_BOT_FAILURES = 3;

export function useChessGame(opts: UseChessGameOptions = {}) {
  const [fen, setFen] = useState(() => new Chess().fen());
  const [history, setHistory] = useState<string[]>([]);
  const [viewIndex, setViewIndex] = useState<number | null>(null); // null = live
  const [playerColor, setPlayerColor] = useState<PlayerColor>(
    opts.playerColor ?? "w",
  );
  const [botElo, setBotElo] = useState(opts.botElo ?? 800);
  const [botStyle, setBotStyle] = useState<BotStyle>(opts.botStyle ?? "stockfish");
  const [personalityId, setPersonalityId] = useState<string | null>(
    opts.personalityId ?? null,
  );
  const [botLine, setBotLine] = useState<string>();
  const [status, setStatus] = useState<GameStatus>("idle");
  const [hintsUsed, setHintsUsed] = useState(0);
  const [hintArrow, setHintArrow] = useState<{
    from: string;
    to: string;
  } | null>(null);
  /** Coach "show best move" — board freezes on fenBefore with an arrow */
  const [coachReview, setCoachReview] = useState<{
    fen: string;
    arrow: { from: string; to: string };
  } | null>(null);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(
    null,
  );
  const [engineReady, setEngineReady] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  const [gameId, setGameId] = useState(newGameId);
  const [botError, setBotError] = useState(false);

  const chessRef = useRef(new Chess());
  /**
   * Bumped by new game, takeback and resign. A bot search or hint started
   * before the bump belongs to a position that no longer exists, so its
   * result is dropped.
   */
  const epoch = useRef(0);
  /** Epoch the bot is currently thinking in, or null */
  const thinkingIn = useRef<number | null>(null);
  const botFailures = useRef(0);
  const onnxRef = useRef<OnnxBotProvider | null>(null);

  // Init engine once
  useEffect(() => {
    const engine = getPlayEngine();
    engine
      .init()
      .then(() => setEngineReady(true))
      .catch((e) => console.error("Engine init failed", e));
    return () => {
      // Keep singleton alive across navigations; dispose only on full unload
    };
  }, []);

  // Resume from IndexedDB
  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Storage can be blocked (private windows); play on without saving
      const saved = await loadCurrentGame().catch(() => undefined);
      if (cancelled) return;
      if (saved) {
        // Keep the opponent across refreshes, even after a finished game
        setPlayerColor(saved.playerColor);
        setBotElo(saved.botElo);
        setBotStyle(saved.botStyle ?? "stockfish");
        setPersonalityId(saved.personalityId ?? null);
      }
      if (saved && saved.history.length > 0 && !saved.result) {
        const chess = new Chess();
        for (const san of saved.history) {
          try {
            chess.move(san);
          } catch {
            break;
          }
        }
        chessRef.current = chess;
        setFen(chess.fen());
        setHistory(chess.history());
        if (saved.gameId) setGameId(saved.gameId);
        setHintsUsed(saved.hintsUsed);
        setStatus(detectStatus(chess));
        const hist = chess.history({ verbose: true });
        const last = hist[hist.length - 1];
        if (last) setLastMove({ from: last.from, to: last.to });
      } else {
        setStatus("playing");
      }
      setHydrated(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const persist = useCallback(async () => {
    const chess = chessRef.current;
    await saveCurrentGame({
      fen: chess.fen(),
      pgn: chess.pgn(),
      history: chess.history(),
      playerColor,
      botElo,
      hintsUsed,
      gameId,
      botStyle,
      personalityId,
      result:
        status === "playing" || status === "thinking" || status === "idle"
          ? undefined
          : status,
    });
  }, [playerColor, botElo, hintsUsed, status, gameId, botStyle, personalityId]);

  useEffect(() => {
    if (!hydrated) return;
    if (status === "idle") return;
    persist().catch((e) => console.warn("Game not saved", e));
  }, [fen, history, status, hydrated, persist]);

  const syncFromChess = useCallback(
    (resigned = false) => {
      const chess = chessRef.current;
      setFen(chess.fen());
      setHistory(chess.history());
      setViewIndex(null);
      setHintArrow(null);
      setStatus(detectStatus(chess, resigned));
    },
    [],
  );

  const playBotMove = useCallback(async () => {
    const startedIn = epoch.current;
    if (thinkingIn.current === startedIn) return;
    const chess = chessRef.current;
    if (chess.isGameOver()) return;
    if (chess.turn() === playerColor) return;

    thinkingIn.current = startedIn;
    setStatus("thinking");
    try {
      const stockfish = getPlayEngine();
      if (!engineReady) await stockfish.init();
      const persona = personalityId ? getPersonality(personalityId) : undefined;
      const elo = persona?.elo ?? botElo;
      const level = getBotLevel(elo);

      let provider: EngineProvider = stockfish;
      // The trained human-move model — Strategy payoff: same getMove path.
      const human = botStyle === "human" || persona?.id === "manas-bot";
      if (human) {
        if (!onnxRef.current) {
          onnxRef.current = new OnnxBotProvider();
          await onnxRef.current.init();
        }
        provider = onnxRef.current;
      } else if (persona && persona.style !== "balanced") {
        provider = new PersonalityWrapper(stockfish, persona);
      }

      const move = human
        ? // the model takes the rating itself, not Stockfish knobs: getBotLevel
          // would clamp e.g. 700 up to Stockfish's 1320 floor
          await provider.getMove(chess.fen(), { elo })
        : await provider.getMove(chess.fen(), {
            movetime: level.movetime,
            skillLevel: level.skillLevel,
            elo: level.elo,
            limitStrength: level.limitStrength,
            multipv: level.pickFromTop > 1 ? level.pickFromTop : 1,
          });

      if (epoch.current !== startedIn) return;

      // Validate with chess.js — never trust raw UCI blindly
      const from = move.uci.slice(0, 2) as Square;
      const to = move.uci.slice(2, 4) as Square;
      const promotion = move.uci.length > 4 ? move.uci[4] : undefined;
      const result = chess.move({
        from,
        to,
        promotion: promotion as "q" | "r" | "b" | "n" | undefined,
      });
      if (!result) throw new Error(`Illegal bot move: ${move.uci}`);
      botFailures.current = 0;
      setLastMove({ from: result.from, to: result.to });
      syncFromChess();
    } catch (e) {
      if (epoch.current !== startedIn) return;
      console.error("Bot move failed", e);
      botFailures.current += 1;
      if (botFailures.current >= MAX_BOT_FAILURES) setBotError(true);
      setStatus("playing");
    } finally {
      if (thinkingIn.current === startedIn) thinkingIn.current = null;
    }
  }, [botElo, botStyle, engineReady, personalityId, playerColor, syncFromChess]);

  // Bot to move after player move / new game as black
  useEffect(() => {
    if (!hydrated || !engineReady) return;
    if (status !== "playing" || botError) return;
    const chess = chessRef.current;
    if (chess.isGameOver()) return;
    if (chess.turn() !== playerColor) {
      void playBotMove();
    }
  }, [fen, status, gameId, botError, hydrated, engineReady, playerColor, playBotMove]);

  const makeMove = useCallback(
    (
      from: string,
      to: string,
      promotion: PromotionPiece = "q",
    ): boolean => {
      if (viewIndex !== null) return false;
      setCoachReview(null);
      setHintArrow(null);
      const chess = chessRef.current;
      if (status !== "playing" && status !== "thinking") return false;
      if (chess.turn() !== playerColor) return false;
      try {
        const result = chess.move({
          from: from as Square,
          to: to as Square,
          promotion,
        });
        if (!result) return false;
        setLastMove({ from: result.from, to: result.to });
        syncFromChess();
        return true;
      } catch {
        // chess.js throws on illegal moves — swallow for drag-drop UX
        return false;
      }
    },
    [playerColor, status, syncFromChess, viewIndex],
  );

  /** Drop whatever the engine is working on for the position being left. */
  const abandonThinking = useCallback(() => {
    epoch.current += 1;
    botFailures.current = 0;
    setBotError(false);
  }, []);

  const newGame = useCallback(
    (
      color: PlayerColor = playerColor,
      elo: number = botElo,
      personaId: string | null = personalityId,
    ) => {
      abandonThinking();
      setGameId(newGameId());
      chessRef.current = new Chess();
      setPlayerColor(color);
      const persona = personaId ? getPersonality(personaId) : undefined;
      setPersonalityId(personaId);
      setBotElo(persona?.elo ?? elo);
      setHintsUsed(0);
      setHintArrow(null);
      setCoachReview(null);
      setLastMove(null);
      setViewIndex(null);
      setHistory([]);
      setBotLine(undefined);
      setFen(chessRef.current.fen());
      setStatus("playing");
    },
    [abandonThinking, playerColor, botElo, personalityId],
  );

  const selectPersonality = useCallback(
    (p: Personality) => {
      newGame(playerColor, p.elo, p.id);
    },
    [newGame, playerColor],
  );

  const resign = useCallback(() => {
    abandonThinking();
    syncFromChess(true);
    const persona = personalityId ? getPersonality(personalityId) : undefined;
    if (persona) setBotLine(randomOneLiner(persona));
  }, [abandonThinking, personalityId, syncFromChess]);

  /** Undo last full move pair (player + bot). Unlimited vs bots. */
  const takeback = useCallback(() => {
    const chess = chessRef.current;
    const hist = chess.history({ verbose: true });
    if (hist.length === 0) return;
    abandonThinking();
    const last = hist[hist.length - 1]!;
    chess.undo();
    // If the last ply was the bot, also undo the player's move before it
    if (last.color !== playerColor) {
      chess.undo();
    }
    const after = chess.history({ verbose: true });
    const prev = after[after.length - 1];
    setLastMove(prev ? { from: prev.from, to: prev.to } : null);
    syncFromChess();
  }, [abandonThinking, playerColor, syncFromChess]);

  const requestHint = useCallback(async () => {
    if (hintsUsed >= 3) return;
    const chess = chessRef.current;
    if (chess.turn() !== playerColor) return;
    const askedAt = chess.fen();
    const askedIn = epoch.current;
    try {
      const engine = getPlayEngine();
      const evaluation = await engine.evaluate(chess.fen(), { depth: 12 });
      const best = evaluation.bestLine[0];
      if (!best || best.length < 4) return;
      // The player moved on while the engine was looking: don't spend the hint
      if (epoch.current !== askedIn || chessRef.current.fen() !== askedAt) return;
      setCoachReview(null);
      setViewIndex(null);
      setHintArrow({ from: best.slice(0, 2), to: best.slice(2, 4) });
      setHintsUsed((h) => h + 1);
    } catch (e) {
      console.error("Hint failed", e);
    }
  }, [hintsUsed, playerColor]);

  /** Show engine best move from a coach report (position before the played move). */
  const showBestMove = useCallback((fenBefore: string, uci: string) => {
    if (!uci || uci.length < 4) return;
    setViewIndex(null);
    setCoachReview({
      fen: fenBefore,
      arrow: { from: uci.slice(0, 2), to: uci.slice(2, 4) },
    });
  }, []);

  const clearCoachReview = useCallback(() => {
    setCoachReview(null);
  }, []);

  /** View-only scrub through earlier positions; null = live */
  const scrubTo = useCallback((index: number | null) => {
    setCoachReview(null);
    setViewIndex(index);
  }, []);

  const viewed = useMemo(() => {
    if (viewIndex === null) return null;
    const temp = new Chess();
    for (const san of history.slice(0, viewIndex + 1)) temp.move(san);
    const last = temp.history({ verbose: true }).at(-1);
    return {
      fen: temp.fen(),
      lastMove: last ? { from: last.from as string, to: last.to as string } : null,
    };
  }, [history, viewIndex]);

  const displayFen = coachReview?.fen ?? viewed?.fen ?? fen;
  const displayArrow = coachReview?.arrow ?? (viewed ? null : hintArrow);

  const isPlayersTurn =
    status === "playing" &&
    viewIndex === null &&
    !coachReview &&
    fen.split(" ")[1] === playerColor;

  return {
    fen: displayFen,
    liveFen: fen,
    history,
    viewIndex,
    playerColor,
    botElo,
    status,
    hintsUsed,
    hintsRemaining: Math.max(0, 3 - hintsUsed),
    hintArrow: displayArrow,
    lastMove: viewed ? viewed.lastMove : lastMove,
    gameId,
    botError,
    engineReady,
    hydrated,
    isPlayersTurn,
    makeMove,
    newGame,
    resign,
    takeback,
    requestHint,
    showBestMove,
    clearCoachReview,
    coachReviewActive: coachReview != null,
    scrubTo,
    botStyle,
    setBotStyle,
    personalityId,
    selectPersonality,
    botLine,
    clearHint: () => {
      setHintArrow(null);
      setCoachReview(null);
    },
  };
}
