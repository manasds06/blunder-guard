/** Small pure helpers over chess.js, shared by every board in the app. */
import { Chess, type Square } from "chess.js";

export type PromotionPiece = "q" | "r" | "b" | "n";

/** Legal destination squares for the piece on `from` (empty if none). */
export function legalTargets(fen: string, from: string): string[] {
  try {
    return [
      ...new Set(
        new Chess(fen)
          .moves({ square: from as Square, verbose: true })
          .map((m) => m.to),
      ),
    ];
  } catch {
    return [];
  }
}

export function isLegalMove(fen: string, from: string, to: string): boolean {
  return legalTargets(fen, from).includes(to);
}

/** True when from→to is a legal pawn promotion, so the player must pick a piece. */
export function isPromotion(fen: string, from: string, to: string): boolean {
  try {
    return new Chess(fen)
      .moves({ square: from as Square, verbose: true })
      .some((m) => m.to === to && m.promotion != null);
  } catch {
    return false;
  }
}

/** Play a UCI move on a chess.js instance; throws if illegal. */
export function playUci(chess: Chess, uci: string) {
  return chess.move({
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci[4],
  });
}
