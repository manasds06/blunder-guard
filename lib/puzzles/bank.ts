/**
 * Built-in puzzle bank, so /puzzles works without a database.
 * When DATABASE_URL is set the API serves Lichess puzzles from there instead.
 *
 * One format everywhere: `fen` is the position the solver sees and moves[0]
 * is the solver's move, then replies alternate.
 *
 * mined.json comes from ml/mine_puzzles.py: positions from real Lichess games
 * (CC0) where Stockfish confirms exactly one winning move. Its ratings are
 * estimates from the human-move model, not from real solvers.
 */
import mined from "./mined.json";

export type PuzzleRecord = {
  id: string;
  fen: string;
  moves: string; // UCI space-separated
  rating: number;
  themes: string[];
  popularity: number;
};

export const LOCAL_PUZZLES: PuzzleRecord[] = [
  {
    id: "local-mate1-backrank",
    fen: "6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1",
    moves: "e1e8",
    rating: 500,
    themes: ["mateIn1", "backRankMate"],
    popularity: 100,
  },
  {
    id: "local-mate1-queen",
    fen: "6k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1",
    moves: "d1d8",
    rating: 400,
    themes: ["mateIn1"],
    popularity: 99,
  },
  {
    id: "local-hanging-queen",
    fen: "rnb1kbnr/pppp1ppp/8/4p3/3qP3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3",
    moves: "f3d4",
    rating: 450,
    themes: ["hangingPiece"],
    popularity: 95,
  },
  ...mined,
];

/** Themes worth filtering by, in display order. The UI shows those the pool has. */
export const CURATED_THEMES = [
  "mateIn1",
  "mateIn2",
  "mateIn3",
  "backRankMate",
  "hangingPiece",
  "fork",
  "discoveredAttack",
  "pin",
  "skewer",
  "trappedPiece",
  "endgame",
] as const;
