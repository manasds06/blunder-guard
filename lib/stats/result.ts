/** Who won, from the player's side. */
import { Chess } from "chess.js";

export type GameResult = "win" | "loss" | "draw" | "resigned";

export function gameResult(
  status: string,
  fen: string,
  playerColor: "w" | "b",
): GameResult | null {
  if (status === "resigned") return "resigned";
  if (status === "checkmate") return fen.split(" ")[1] === playerColor ? "loss" : "win";
  if (status === "stalemate" || status === "draw") return "draw";
  return null;
}

/** Status line for a finished game, e.g. "checkmate — you win". */
export function resultText(status: string, fen: string, playerColor: "w" | "b", history: string[]): string {
  const result = gameResult(status, fen, playerColor);
  if (status === "checkmate") return result === "win" ? "checkmate — you win" : "checkmate — bot wins";
  if (status === "resigned") return "you resigned";
  if (status === "stalemate") return "draw — stalemate";
  const chess = new Chess();
  for (const san of history) chess.move(san);
  if (chess.isInsufficientMaterial()) return "draw — not enough pieces to mate";
  if (chess.isThreefoldRepetition()) return "draw — same position three times";
  return "draw — 50 moves without progress";
}
