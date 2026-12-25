/**
 * Blunder risk: are players at this level likely to go wrong in this position?
 *
 * Boosted trees trained on real Lichess games (docs/BLUNDER_RISK.md). Every
 * input is known BEFORE the move. The features mirror ml/bgml/blunder.py;
 * risk.test.ts checks them against Python's numbers on real positions.
 */
import { Chess, SQUARES, type Color, type PieceSymbol, type Square } from "chess.js";

const TREES_URL = "/models/blunder-trees.json";
/** The riskiest 10% of positions in the comparison games (ml/check_blunder_app.py) */
export const ALERT_LOGIT = -1.473;

export type Trees = {
  features: string[];
  depth: number;
  base: number;
  edges: number[][];
  /** Per tree: feature and cut for each inner node, value for each leaf */
  trees: [number[], number[], number[]][];
};

const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const PIECES: PieceSymbol[] = ["p", "n", "b", "r", "q"];
const other = (c: Color): Color => (c === "w" ? "b" : "w");

/** The position without its en passant square, optionally with the other side to move. */
function view(fen: string, turn?: Color): Chess {
  const [board, side, castling] = fen.split(" ");
  return new Chess(`${board} ${turn ?? side} ${castling} - 0 1`);
}

/** Value of one side's pieces: hanging (max, sum), attacked by something cheaper (max), attacked (count). */
function danger(chess: Chess, side: Color): number[] {
  let hangMax = 0, hangSum = 0, lesser = 0, attacked = 0;
  for (const sq of SQUARES) {
    const piece = chess.get(sq);
    if (!piece || piece.color !== side || piece.type === "k") continue;
    const hitters = chess.attackers(sq, other(side));
    if (hitters.length === 0) continue;
    const v = VALUE[piece.type];
    attacked++;
    if (!chess.isAttacked(sq, side)) {
      hangMax = Math.max(hangMax, v);
      hangSum += v;
    }
    // A king counts as expensive: it is never the cheaper attacker
    if (Math.min(...hitters.map((h) => VALUE[chess.get(h)!.type] || 99)) < v) lesser = Math.max(lesser, v);
  }
  return [hangMax, hangSum, lesser, attacked];
}

const kingSquare = (chess: Chess, side: Color): Square =>
  SQUARES.find((s) => {
    const p = chess.get(s);
    return p?.type === "k" && p.color === side;
  })!;

function kingRing(chess: Chess, side: Color): number {
  const king = kingSquare(chess, side);
  const near = (a: string, b: string, i: number) => Math.abs(a.charCodeAt(i) - b.charCodeAt(i)) <= 1;
  return SQUARES.filter(
    (s) => s !== king && near(s, king, 0) && near(s, king, 1) && chess.isAttacked(s, other(side)),
  ).length;
}

/** Pieces that cannot move away without exposing their own king. */
function pinned(chess: Chess, side: Color): number {
  const king = kingSquare(chess, side);
  const before = chess.attackers(king, other(side)).length;
  let n = 0;
  for (const sq of SQUARES) {
    const piece = chess.get(sq);
    if (!piece || piece.color !== side || piece.type === "k") continue;
    chess.remove(sq);
    if (chess.attackers(king, other(side)).length > before) n++;
    chess.put(piece, sq);
  }
  return n;
}

const checks = (sans: string[]) => sans.filter((s) => /[+#]$/.test(s)).length;

function home(chess: Chess, side: Color): number {
  const rank = side === "w" ? "1" : "8";
  return SQUARES.filter((s) => {
    const p = chess.get(s);
    return s[1] === rank && p?.color === side && (p.type === "n" || p.type === "b");
  }).length;
}

/** `cp` is the evaluation for the side to move; `ply` the number of half-moves already played. */
export function riskFeatures(
  fen: string,
  opts: { elo: number; opponentElo: number; ply: number; cp: number },
): number[] {
  const chess = view(fen);
  const me = chess.turn();
  const them = other(me);
  const win = 1 / (1 + Math.exp(-0.00368208 * Math.max(-10_000, Math.min(10_000, opts.cp))));
  const pieces = SQUARES.flatMap((s) => chess.get(s) ?? []);
  const count = (c: Color) => PIECES.map((t) => pieces.filter((p) => p.color === c && p.type === t).length);
  const moves = chess.moves({ verbose: true });
  const inCheck = chess.inCheck();
  return [
    opts.elo, opts.opponentElo, opts.ply, win, Math.abs(win - 0.5),
    ...count(me), ...count(them),
    moves.length, moves.filter((m) => m.captured).length, checks(moves.map((m) => m.san)), Number(inCheck),
    ...danger(chess, me), ...danger(chess, them),
    kingRing(chess, me), kingRing(chess, them),
    pinned(chess, me), inCheck ? 0 : checks(view(fen, them).moves()),
    home(chess, me), home(chess, them),
  ];
}

export function riskLogit(model: Trees, features: number[]): number {
  // Bin = how many edges lie below the value, as in boost.py (which stores 32-bit floats)
  const bins = features.map((v, j) => model.edges[j]!.filter((e) => e < Math.fround(v)).length);
  let z = model.base;
  for (const [feature, cut, value] of model.trees) {
    let node = 0;
    for (let level = 0; level < model.depth; level++) {
      const at = 2 ** level - 1 + node;
      node = node * 2 + (bins[feature[at]!]! > cut[at]! ? 1 : 0);
    }
    z += value[node]!;
  }
  return z;
}

/** The model saw no opening moves and no decided games, so it says nothing about them. */
export const riskApplies = (ply: number, cp: number) => ply >= 5 && Math.abs(cp) <= 1000;

let loading: Promise<Trees> | null = null;

export function loadTrees(): Promise<Trees> {
  loading ??= fetch(TREES_URL).then((r) => {
    if (!r.ok) throw new Error(`${TREES_URL}: ${r.status}`);
    return r.json() as Promise<Trees>;
  });
  loading.catch(() => (loading = null)); // try again next time
  return loading;
}
