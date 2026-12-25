/**
 * Pure puzzle logic: which puzzle comes next, the daily streak, and the
 * review schedule. No storage here, so all of it is unit-tested.
 */
import { Chess } from "chess.js";
import { playUci } from "@/lib/chess/moves";
import type { PuzzleRecord } from "./bank";

const DAY = 24 * 60 * 60 * 1000;
/** Leitner boxes: a missed puzzle returns after 1, then 3, then 7 days. */
export const INTERVALS_MS = [1 * DAY, 3 * DAY, 7 * DAY];

/** Local calendar day, so "today" rolls over at the player's midnight, not UTC's. */
export function dayKey(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export type DailyProgress = {
  dailyGoal: number;
  dailyCount: number;
  dailyDate: string;
  streak: number;
};

/** On a new day: reset the count, and keep the streak only if yesterday's goal was met. */
export function rollDay<T extends DailyProgress>(meta: T, now: Date): T {
  const today = dayKey(now);
  if (meta.dailyDate === today) return meta;
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  const kept = meta.dailyDate === dayKey(y) && meta.dailyCount >= meta.dailyGoal;
  return { ...meta, dailyCount: 0, dailyDate: today, streak: kept ? meta.streak : 0 };
}

/**
 * Next review after an attempt, or null for "not in the queue".
 * Only misses enter it; solving the last box graduates the puzzle.
 */
export function nextReview(
  existing: { intervalIndex: number } | undefined,
  solved: boolean,
  now: number,
): { intervalIndex: number; dueAt: number } | null {
  if (!solved) return { intervalIndex: 0, dueAt: now + INTERVALS_MS[0]! };
  if (!existing) return null;
  const intervalIndex = existing.intervalIndex + 1;
  if (intervalIndex >= INTERVALS_MS.length) return null;
  return { intervalIndex, dueAt: now + INTERVALS_MS[intervalIndex]! };
}

export type ChooseOptions = {
  puzzles: PuzzleRecord[];
  userRating: number;
  /** Puzzle ids due for review, most overdue first */
  due?: string[];
  /** Recently attempted ids, newest first */
  recent?: string[];
  themes?: string[];
  random?: () => number;
};

/**
 * Due reviews first, then an unseen puzzle near the player's rating, then the
 * least recently seen. Themes always apply. Null = nothing has that theme.
 */
export function choosePuzzle(opts: ChooseOptions): PuzzleRecord | null {
  const { puzzles, userRating, due = [], recent = [], themes = [], random = Math.random } = opts;
  const matching = themes.length
    ? puzzles.filter((p) => themes.some((t) => p.themes.includes(t)))
    : puzzles;
  if (matching.length === 0) return null;

  const byId = new Map(matching.map((p) => [p.id, p]));
  for (const id of due) {
    const p = byId.get(id);
    if (p) return p;
  }

  const seen = new Set(recent);
  const fresh = matching.filter((p) => !seen.has(p.id));
  if (fresh.length > 0) {
    const gap = (p: PuzzleRecord) => Math.abs(p.rating - userRating);
    const nearest = Math.min(...fresh.map(gap));
    const window = Math.max(100, nearest);
    const pool = fresh.filter((p) => gap(p) <= window);
    return pool[Math.floor(random() * pool.length)]!;
  }
  // Everything was seen: the one attempted longest ago
  for (let i = recent.length - 1; i >= 0; i--) {
    const p = byId.get(recent[i]!);
    if (p) return p;
  }
  return matching[0]!;
}

/**
 * Lichess rows store the position BEFORE the opponent's last move, with that
 * move first in the list. Play it, so every puzzle in the app has one format:
 * `fen` is the solver's position and moves[0] is the solver's move.
 */
export function fromLichess(row: PuzzleRecord): PuzzleRecord | null {
  const [setup, ...solution] = row.moves.trim().split(/\s+/);
  if (!setup || solution.length === 0) return null;
  try {
    const chess = new Chess(row.fen);
    playUci(chess, setup);
    return { ...row, fen: chess.fen(), moves: solution.join(" ") };
  } catch {
    return null;
  }
}

/** Is this the solution move? A different move that also checkmates counts. */
export function isSolution(fen: string, expected: string, played: string): boolean {
  if (played === expected) return true;
  try {
    const chess = new Chess(fen);
    playUci(chess, played);
    return chess.isCheckmate();
  } catch {
    return false;
  }
}
