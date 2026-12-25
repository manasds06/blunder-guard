"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Board } from "@/components/Board";
import { ActionBar } from "@/components/ActionBar";
import { BotSetup, type Opponent } from "@/components/BotSetup";
import { PlayerBar } from "@/components/PlayerBar";
import { MoveList } from "@/components/MoveList";
import { CoachSummary, CoachVerdict } from "@/components/CoachDialog";
import { Dialog } from "@/components/Dialog";
import { TurnLight } from "@/components/TurnLight";
import { CoachSettings } from "@/components/CoachSettings";
import { BlunderCheckModal } from "@/components/BlunderCheckModal";
import { duskOf } from "@/lib/coach/light";
import { useChessGame, type GameStatus } from "@/hooks/useChessGame";
import { useCoach } from "@/hooks/useCoach";
import { useRisk } from "@/hooks/useRisk";
import { quickBlunderCheck } from "@/lib/coach/detector";
import { getPlayEngine } from "@/lib/engine/stockfish";
import { getPersonality } from "@/lib/engine/personalities";
import { PromotionPicker } from "@/components/PromotionPicker";
import { isLegalMove, isPromotion, type PromotionPiece } from "@/lib/chess/moves";
import { recordGameStat } from "@/lib/stats/aggregate";
import { gameResult, resultText } from "@/lib/stats/result";
import type { LlmProviderId } from "@/lib/llm/provider";

const RESULT_TITLE = { win: "You won", loss: "You lost", draw: "It’s a draw", resigned: "You resigned" };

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

  const [dialog, setDialog] = useState<"opponent" | "settings" | null>(null);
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
  /** What the coach was saying when closed; the next move brings it back */
  const [dismissed, setDismissed] = useState<string>();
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
  const { current } = coach;
  // Commenting on a finished game waits for no click; looking back at a move goes first
  const coachTopic =
    gameOver && !coach.looksBack ? `${game.gameId} over` : current && `${game.gameId} ${current.line}`;
  const coachOpen = coachTopic !== undefined && coachTopic !== dismissed;
  const looksBack = game.viewIndex !== null || game.coachReviewActive;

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

  function backToGame() {
    coach.select(null);
    game.scrubTo(null);
  }

  function start(o: Opponent) {
    setDialog(null);
    leaving(() => {
      game.setBotStyle(o.style);
      game.newGame(o.color, o.elo, o.personalityId);
    });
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
    ? `${game.botElo} elo, ${persona.style}`
    : `${game.botElo} elo`;

  const yourStatus = checking
    ? "blunder check…"
    : looksBack
      ? "looking back"
      : game.isPlayersTurn && game.status === "playing"
        ? "your turn"
        : gameOver
          ? "game over"
          : "waiting";

  return (
    <div className="board-page">
      {/* ——— Board column ——— */}
      <div className="board-width mx-auto flex flex-col items-center gap-2">
        <PlayerBar
          name={botName}
          subtitle={botSubtitle}
          onOpen={() => setDialog("opponent")}
          openLabel="Change opponent"
          note={
            // For phones, where the words sit below the board. Inside the bar, so it never moves the board
            <span role="status" className="font-bold text-[var(--fg)] min-[60rem]:sr-only" data-testid="risk-alert">
              {risky && <>Tricky position</>}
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
          note={
            looksBack && (
              <button type="button" className="btn btn-primary py-1" onClick={backToGame} data-testid="back-to-game">
                Back to the game
              </button>
            )
          }
          end={
            <button
              type="button"
              aria-label="Settings"
              aria-haspopup="dialog"
              title="Settings"
              className="-mr-2 flex h-9 w-9 items-center justify-center rounded-lg hover:bg-[var(--hover)]"
              onClick={() => setDialog("settings")}
              data-testid="open-settings"
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                <path d="M4 7h9m5 0h2M4 17h2m5 0h9" />
                <circle cx="15.500" cy="7" r="2.500" />
                <circle cx="8.500" cy="17" r="2.500" />
              </svg>
            </button>
          }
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
      </div>

      {/* ——— Beside the board (below it on a phone): the coach, your turn, the moves ——— */}
      <aside className="play-side">
        {coachOpen && (
          <div key={coachTopic} className="coach-slot">
            {gameOver && !coach.looksBack ? (
              <CoachSummary
                title={RESULT_TITLE[gameResult(game.status, game.liveFen, game.playerColor) ?? "draw"]}
                summary={coach.summary}
                lesson={coach.biggestLesson}
                quote={game.botLine}
                onNewGame={() => leaving(() => game.newGame())}
                onClose={() => setDismissed(coachTopic)}
              />
            ) : (
              current && (
                <CoachVerdict
                  san={current.san}
                  item={current.item}
                  onShowBestMove={
                    game.coachReviewActive
                      ? undefined
                      : () => current.item && game.showBestMove(current.item.report.fenBefore, current.item.report.bestMove)
                  }
                  onClose={() => {
                    setDismissed(coachTopic);
                    game.clearCoachReview();
                  }}
                />
              )
            )}
          </div>
        )}
        <TurnLight readings={readings} playersTurn={game.isPlayersTurn && !gameOver} live={riskAlertsOn} />
        <section className="flex min-h-0 flex-col max-[60rem]:max-h-80 min-[60rem]:flex-1">
          <h2 className="mb-1.5 border-b border-[var(--border-strong)] pb-1.5 text-lg font-semibold">Moves</h2>
          {game.history.length === 0 && (
            <p className="text-[var(--muted)]">Click a move here to go back to it and hear the coach again.</p>
          )}
          <MoveList
            history={game.history}
            viewIndex={game.viewIndex}
            onScrub={(ply) => {
              // Only your own moves have a verdict
              coach.select(ply % 2 === (game.playerColor === "w" ? 0 : 1) ? ply : null);
              setDismissed(undefined);
              game.scrubTo(ply);
            }}
            verdicts={Object.fromEntries(coach.items.map((i) => [i.ply, i.report.classification]))}
            risk={new Map(readings.map((r) => [r.ply, r.logit]))}
          />
        </section>
      </aside>

      <Dialog open={dialog === "opponent"} title="Choose your opponent" onClose={() => setDialog(null)}>
        {dialog === "opponent" && (
          <BotSetup
            current={{ color: game.playerColor, elo: game.botElo, style: game.botStyle, personalityId: game.personalityId }}
            gameInProgress={game.history.length > 0 && !gameOver}
            onStart={start}
          />
        )}
      </Dialog>
      {/* Always mounted: it also loads the saved settings */}
      <Dialog open={dialog === "settings"} title="Settings" onClose={() => setDialog(null)}>
        <CoachSettings
          available={availableLlms}
          onChange={(s) => {
            setBlunderCheckOn(s.blunderCheckMode);
            setRiskAlertsOn(s.riskAlerts ?? true);
          }}
        />
      </Dialog>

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
