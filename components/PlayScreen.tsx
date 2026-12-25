"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Board } from "@/components/Board";
import { ActionBar } from "@/components/ActionBar";
import { BotSetup } from "@/components/BotSetup";
import { PlayerBar } from "@/components/PlayerBar";
import { MoveList } from "@/components/MoveList";
import { CoachBanner } from "@/components/CoachBanner";
import { TurnLight } from "@/components/TurnLight";
import { CoachPanel } from "@/components/CoachPanel";
import { CoachSettings } from "@/components/CoachSettings";
import { BlunderCheckModal } from "@/components/BlunderCheckModal";
import { duskOf } from "@/lib/coach/light";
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
  const { risky, readings } = useRisk({
    past,
    fen: game.liveFen,
    ply: game.history.length,
    elo: game.botElo,
    enabled: riskAlertsOn && game.engineReady && game.isPlayersTurn && !gameOver,
  });

  const reading = readings.at(-1)?.logit ?? null;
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
    <div className="play-grid mx-auto w-full max-w-[86rem] px-4 pb-6 pt-2">
      {/* ——— Board column ——— */}
      <div className="board-width mx-auto flex [grid-area:board] flex-col items-center gap-2">
        <PlayerBar
          name={botName}
          subtitle={botSubtitle}
          note={
            // Lives inside the bar so that it never moves the board
            <span role="status" className="font-bold text-[var(--fg)]" data-testid="risk-alert">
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

        <div className="w-full pt-[5%]" data-testid="game-board" data-low={risky || undefined}>
          <Board
            id="play"
            fen={game.fen}
            orientation={game.playerColor === "w" ? "white" : "black"}
            movable={game.isPlayersTurn && !checking && !pendingMove}
            lastMove={game.coachReviewActive ? null : game.lastMove}
            arrow={game.hintArrow}
            onMove={onMove}
            dusk={reading === null ? 0 : duskOf(reading)}
            lightsPage
          />
        </div>

        <PlayerBar
          name="You"
          subtitle={game.playerColor === "w" ? "White" : "Black"}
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

      {/* ——— What to know right now ——— */}
      <section className="flex min-w-0 flex-col gap-4 [grid-area:say]">
        <TurnLight readings={readings} playersTurn={game.isPlayersTurn && !gameOver} live={riskAlertsOn} />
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
      </section>

      {/* ——— Tabbed sidebar ——— */}
      <aside className="flex min-w-0 flex-col [grid-area:side]">
        <div className="flex min-h-[16rem] flex-1 flex-col">
          <div className="flex gap-5 border-b border-[var(--border-strong)]">
            {TABS.map((t) => (
              <button
                key={t}
                type="button"
                className={`relative py-2 capitalize tabular text-[0.875rem] transition-colors ${
                  tab === t
                    ? "text-[var(--fg)]"
                    : "text-[var(--muted)] hover:text-[var(--fg)]"
                }`}
                onClick={() => setTab(t)}
                data-testid={`tab-${t}`}
              >
                {t}
                {tab === t && (
                  <span className="absolute inset-x-0 -bottom-px h-0.5 bg-[var(--fg)]" />
                )}
              </button>
            ))}
          </div>

          {/* Keep all tabs mounted so state (settings, scroll) survives switches */}
          <div className="flex-1 pt-3">
            <div className={tab === "coach" ? "" : "hidden"}>
              <CoachPanel
                items={coach.items}
                activePly={coach.latestPly}
                readings={readings}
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
