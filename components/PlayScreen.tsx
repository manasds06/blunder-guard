"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GameBoard } from "@/components/GameBoard";
import { ActionBar } from "@/components/ActionBar";
import { BotSetup } from "@/components/BotSetup";
import { PlayerBar } from "@/components/PlayerBar";
import { MoveList } from "@/components/MoveList";
import { CoachBanner } from "@/components/CoachBanner";
import { DepthPanel } from "@/components/DepthPanel";
import { CoachPanel } from "@/components/CoachPanel";
import { CoachSettings } from "@/components/CoachSettings";
import { BlunderCheckModal } from "@/components/BlunderCheckModal";
import { useChessGame, type GameStatus } from "@/hooks/useChessGame";
import { useCoach } from "@/hooks/useCoach";
import { useRisk } from "@/hooks/useRisk";
import { quickBlunderCheck } from "@/lib/coach/detector";
import { getPlayEngine } from "@/lib/engine/stockfish";
import { getPersonality } from "@/lib/engine/personalities";
import type { MistakeReport } from "@/lib/coach/detector";
import { PromotionPicker } from "@/components/PromotionPicker";
import { isLegalMove, isPromotion, type PromotionPiece } from "@/lib/chess/moves";
import { recordGameStat } from "@/lib/stats/aggregate";
import { gameResult, resultText } from "@/lib/stats/result";
import type { LlmProviderId } from "@/lib/llm/provider";

const TABS = ["coach", "moves", "opponent", "settings"] as const;
type Tab = (typeof TABS)[number];

function botStatusText(
  engineReady: boolean,
  status: GameStatus,
  botError: boolean,
  result: string,
): string {
  if (!engineReady) return "loading engine…";
  if (botError) return "engine error — try a takeback";
  switch (status) {
    case "thinking":
      return "thinking";
    case "checkmate":
    case "stalemate":
    case "draw":
    case "resigned":
      return result;
    default:
      return "ready";
  }
}

export function PlayScreen() {
  const game = useChessGame({ botElo: 800, playerColor: "w" });
  const gameOver =
    game.status === "checkmate" ||
    game.status === "stalemate" ||
    game.status === "draw" ||
    game.status === "resigned";

  const coach = useCoach({
    history: game.history,
    playerColor: game.playerColor,
    enabled: game.hydrated && game.engineReady,
    gameOver,
  });

  const [tab, setTab] = useState<Tab>("coach");
  const [blunderCheckOn, setBlunderCheckOn] = useState(true);
  const [riskAlertsOn, setRiskAlertsOn] = useState(true);
  const [pendingMove, setPendingMove] = useState<{
    from: string;
    to: string;
    promotion?: PromotionPiece;
  } | null>(null);
  const [promoting, setPromoting] = useState<{ from: string; to: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [dangerMap, setDangerMap] = useState(false);
  const [availableLlms, setAvailableLlms] = useState<LlmProviderId[]>([]);
  /** The verdict whose banner was closed; a newer verdict shows again */
  const [dismissed, setDismissed] = useState<MistakeReport | null>(null);
  const bestMoveShown = game.coachReviewActive;
  const checkGen = useRef(0);

  useEffect(() => {
    void fetch("/api/coach")
      .then((r) => r.json())
      .then((d: { available?: LlmProviderId[] }) => {
        setAvailableLlms(d.available ?? []);
      })
      .catch(() => undefined);
  }, []);

  const past = useMemo(
    () => coach.items.map(({ ply, report }) => ({ ply, fen: report.fenBefore, evaluation: report.evalBefore })),
    [coach.items],
  );
  const verdicts = useMemo(
    () => Object.fromEntries(coach.items.map(({ ply, report }) => [ply, report.classification])),
    [coach.items],
  );
  const { risky, readings } = useRisk({
    past,
    fen: game.liveFen,
    ply: game.history.length,
    elo: game.botElo,
    enabled: riskAlertsOn && game.engineReady && game.isPlayersTurn && !gameOver,
  });

  const latest = coach.latestItem;
  const showBanner = latest != null && latest.report !== dismissed;

  // A new verdict closes the "best move" view of an older one
  const { clearCoachReview } = game;
  useEffect(() => {
    clearCoachReview();
  }, [coach.latestPly, clearCoachReview]);

  // Save the result, updating the blunder count as the last verdicts arrive.
  // Keyed by game, so this can run many times without counting it twice.
  const { gameId, botElo, status, liveFen, playerColor, history } = game;
  const { blunders } = coach.summary;
  useEffect(() => {
    const result = gameResult(status, liveFen, playerColor);
    if (!result || history.length < 2) return;
    void recordGameStat({ id: gameId, result, botElo, blunders, date: Date.now() });
  }, [gameId, status, liveFen, playerColor, history.length, botElo, blunders]);

  /** Forget a move that is still being checked: its position is going away. */
  const cancelPending = useCallback(() => {
    checkGen.current++;
    setChecking(false);
    setPendingMove(null);
    setPromoting(null);
  }, []);

  const commitMove = useCallback(
    (from: string, to: string, promotion?: PromotionPiece) => {
      game.clearHint();
      return game.makeMove(from, to, promotion);
    },
    [game],
  );

  const onMove = useCallback(
    (from: string, to: string, promotion?: PromotionPiece) => {
      if (!game.isPlayersTurn || !isLegalMove(game.liveFen, from, to)) return false;
      if (!promotion && isPromotion(game.liveFen, from, to)) {
        setPromoting({ from, to });
        return false;
      }

      if (!blunderCheckOn) {
        return commitMove(from, to, promotion);
      }

      const gen = ++checkGen.current;
      setChecking(true);

      void (async () => {
        try {
          const engine = getPlayEngine();
          await engine.init();
          const result = await quickBlunderCheck(
            engine,
            game.liveFen,
            from,
            to,
            promotion,
          );
          if (gen !== checkGen.current) return;
          if (result.warn) {
            setPendingMove({ from, to, promotion });
          } else {
            commitMove(from, to, promotion);
          }
        } catch {
          if (gen === checkGen.current) commitMove(from, to, promotion);
        } finally {
          if (gen === checkGen.current) setChecking(false);
        }
      })();

      return false;
    },
    [blunderCheckOn, commitMove, game.isPlayersTurn, game.liveFen],
  );

  if (!game.hydrated) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-[var(--muted)]">
        Loading game…
      </div>
    );
  }

  function leaving(action: () => void) {
    cancelPending();
    action();
  }

  const persona = game.personalityId
    ? getPersonality(game.personalityId)
    : undefined;
  const botName =
    persona?.name ?? (game.botStyle === "human" ? "Human-like bot" : "Stockfish");
  const botSubtitle = persona
    ? `${game.botElo} elo · ${persona.style}`
    : `${game.botElo} elo`;

  const yourStatus = checking
    ? "blunder check…"
    : game.coachReviewActive
      ? "reviewing"
      : game.isPlayersTurn && game.status === "playing"
        ? "your turn"
        : gameOver
          ? "game over"
          : "waiting";

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
      {/* ——— Board column ——— */}
      <div className="board-width mx-auto flex flex-col items-center gap-2">
        <PlayerBar
          name={botName}
          subtitle={botSubtitle}
          hue={persona?.hue ?? 45}
          initial={botName.slice(0, 1)}
          note={
            // Lives inside the bar so that it never moves the board
            <span role="status" className="font-bold text-[var(--danger)]" data-testid="risk-alert">
              {risky && <>Tricky position<span className="hidden sm:inline">. Take your time.</span></>}
            </span>
          }
          active={game.status === "thinking"}
          thinking={game.status === "thinking"}
          statusText={botStatusText(
            game.engineReady,
            game.status,
            game.botError,
            gameOver
              ? resultText(game.status, game.liveFen, game.playerColor, game.history)
              : "",
          )}
          statusTestId="game-status"
        />

        <GameBoard
          fen={game.fen}
          orientation={game.playerColor === "w" ? "white" : "black"}
          allowMoves={game.isPlayersTurn && !checking && !pendingMove}
          lastMove={game.coachReviewActive ? null : game.lastMove}
          hintArrow={game.hintArrow}
          onMove={onMove}
          danger={risky}
          dangerMap={dangerMap}
        />

        <PlayerBar
          name="You"
          subtitle={game.playerColor === "w" ? "White" : "Black"}
          hue={null}
          initial="Y"
          note={
            <button
              type="button"
              className="btn btn-ghost px-3 py-1"
              aria-pressed={dangerMap}
              onClick={() => setDangerMap((on) => !on)}
              data-testid="danger-map-toggle"
            >
              Danger map
            </button>
          }
          active={
            game.isPlayersTurn && game.status === "playing" && !checking
          }
          statusText={yourStatus}
          statusTestId="turn-indicator"
        />

        <div className="w-full">
          <ActionBar
            status={game.status}
            hintsRemaining={game.hintsRemaining}
            onNewGame={() => leaving(() => game.newGame())}
            onResign={() => leaving(game.resign)}
            onTakeback={() => leaving(game.takeback)}
            onHint={() => void game.requestHint()}
          />
        </div>

        {gameOver && game.botLine && (
          <p className="text-sm text-[var(--accent)]">“{game.botLine}”</p>
        )}
      </div>

      {/* ——— Tabbed sidebar ——— */}
      <aside className="flex min-w-0 flex-col gap-4">
        <DepthPanel
          readings={readings}
          verdicts={verdicts}
          playersTurn={game.isPlayersTurn && !gameOver}
          live={riskAlertsOn}
          dangerMap={dangerMap}
          onSelect={(ply) => {
            if (!(ply in verdicts)) return;
            coach.select(ply);
            setDismissed(null);
            game.clearCoachReview();
          }}
        />
        <CoachBanner
          report={showBanner ? latest?.report : undefined}
          explanation={
            showBanner
              ? latest?.explanation
              : undefined
          }
          loading={showBanner && Boolean(latest?.explaining)}
          bestMoveShown={bestMoveShown}
          onShowBestMove={
            latest?.report.bestMove
              ? () => {
                  game.showBestMove(
                    latest.report.fenBefore,
                    latest.report.bestMove,
                  );
                }
              : undefined
          }
          onDismiss={
            showBanner
              ? () => {
                  setDismissed(latest?.report ?? null);
                  game.clearCoachReview();
                }
              : undefined
          }
        />
        {game.coachReviewActive && (
          <button
            type="button"
            className="tabular text-[0.9375rem] text-[var(--accent)] hover:underline"
            onClick={game.clearCoachReview}
          >
            Back to the live position
          </button>
        )}

        <div className="card flex min-h-[20rem] flex-col overflow-hidden">
          <div className="grid grid-cols-4 border-b border-[var(--border)]">
            {TABS.map((t) => (
              <button
                key={t}
                type="button"
                className={`relative px-2 py-2.5 capitalize tabular text-[0.875rem] transition-colors ${
                  tab === t
                    ? "text-[var(--fg)]"
                    : "text-[var(--muted)] hover:text-[var(--fg)]"
                }`}
                onClick={() => setTab(t)}
                data-testid={`tab-${t}`}
              >
                {t}
                {tab === t && (
                  <span className="absolute inset-x-3 bottom-0 h-px bg-[var(--accent)]" />
                )}
              </button>
            ))}
          </div>

          {/* Keep all tabs mounted so state (settings, scroll) survives switches */}
          <div className="flex-1 overflow-y-auto p-4">
            <div className={tab === "coach" ? "" : "hidden"}>
              <CoachPanel
                items={coach.items}
                activePly={coach.latestPly}
                onSelect={(ply) => {
                  coach.select(ply);
                  setDismissed(null);
                  game.clearCoachReview();
                }}
                summary={coach.summary}
                biggestLesson={coach.biggestLesson}
                gameOver={gameOver}
              />
            </div>
            <div className={tab === "moves" ? "" : "hidden"}>
              <MoveList
                history={game.history}
                viewIndex={game.viewIndex}
                onScrub={game.scrubTo}
              />
            </div>
            <div className={tab === "opponent" ? "" : "hidden"}>
              <BotSetup
                botElo={game.botElo}
                playerColor={game.playerColor}
                personalityId={game.personalityId}
                botStyle={game.botStyle}
                onBotStyle={(s) => {
                  leaving(() => {
                    game.setBotStyle(s);
                    game.newGame(game.playerColor, game.botElo, null);
                  });
                }}
                onBotElo={(elo) => {
                  leaving(() => game.newGame(game.playerColor, elo, null));
                }}
                onColor={(c) => {
                  leaving(() => game.newGame(c, game.botElo, game.personalityId));
                }}
                onSelectPersonality={(p) => leaving(() => game.selectPersonality(p))}
              />
            </div>
            <div className={tab === "settings" ? "" : "hidden"}>
              <CoachSettings
                available={availableLlms}
                onChange={(s) => {
                  setBlunderCheckOn(s.blunderCheckMode);
                  setRiskAlertsOn(s.riskAlerts ?? true);
                }}
              />
            </div>
          </div>
        </div>
      </aside>

      <PromotionPicker
        open={promoting !== null}
        onCancel={() => setPromoting(null)}
        onPick={(piece) => {
          setPromoting(null);
          if (promoting) onMove(promoting.from, promoting.to, piece);
        }}
      />
      <BlunderCheckModal
        open={pendingMove != null}
        onCancel={() => setPendingMove(null)}
        onPlayAnyway={() => {
          if (pendingMove) {
            commitMove(pendingMove.from, pendingMove.to, pendingMove.promotion);
            setPendingMove(null);
          }
        }}
      />
    </div>
  );
}
