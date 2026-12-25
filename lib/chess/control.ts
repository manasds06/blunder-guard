/** Who controls each square, seen from one side. Counts attackers only; it never suggests a move. */
import { Chess, SQUARES, type Color, type Square } from "chess.js";

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 99 } as const;

export type SquareControl = {
  square: Square;
  /** Your pieces covering the square minus theirs */
  balance: number;
  /** Your piece here is attacked, and is undefended or attacked by something cheaper */
  atRisk: boolean;
};

export function boardControl(fen: string, side: Color): SquareControl[] {
  const chess = new Chess(fen);
  const them: Color = side === "w" ? "b" : "w";
  return SQUARES.map((square) => {
    const ours = chess.attackers(square, side).length;
    const hitters = chess.attackers(square, them);
    const piece = chess.get(square);
    const mine = piece?.color === side && piece.type !== "k";
    const cheapest = Math.min(...hitters.map((h) => VALUE[chess.get(h)!.type]));
    return {
      square,
      balance: ours - hitters.length,
      atRisk: Boolean(mine && hitters.length > 0 && (ours === 0 || cheapest < VALUE[piece!.type])),
    };
  });
}
