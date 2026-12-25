/**
 * Puzzle session engine — selection, playback validation, rating updates.
 */
import type { PuzzleRecord } from "./bank";
import { choosePuzzle, dayKey, rollDay } from "./progress";
import { updatePuzzleRating } from "./rating";
import { getDueReviews, scheduleReview } from "./srs";
import { openDB, type DBSchema, type IDBPDatabase } from "idb";

type PuzzleMeta = {
  id: "meta";
  puzzleRating: number;
  dailyGoal: number;
  dailyCount: number;
  dailyDate: string;
  streak: number;
};

type Attempt = {
  id: string;
  puzzleId: string;
  solved: boolean;
  date: number;
  userRatingAfter: number;
};

interface PuzzleProgressDB extends DBSchema {
  puzzleMeta: { key: string; value: PuzzleMeta };
  puzzleAttempts: {
    key: string;
    value: Attempt;
    indexes: { "by-puzzle": string };
  };
}

let dbp: Promise<IDBPDatabase<PuzzleProgressDB>> | null = null;

function progressDb(): Promise<IDBPDatabase<PuzzleProgressDB>> {
  if (!dbp) {
    dbp = openDB<PuzzleProgressDB>("blunder-guard-puzzles", 1, {
      upgrade(database) {
        database.createObjectStore("puzzleMeta", { keyPath: "id" });
        const attempts = database.createObjectStore("puzzleAttempts", {
          keyPath: "id",
        });
        attempts.createIndex("by-puzzle", "puzzleId");
      },
    });
  }
  return dbp;
}

export async function getPuzzleMeta(): Promise<PuzzleMeta> {
  const db = await progressDb();
  const existing = await db.get("puzzleMeta", "meta");
  if (existing) {
    const next = rollDay(existing, new Date());
    if (next !== existing) await db.put("puzzleMeta", next);
    return next;
  }
  const fresh: PuzzleMeta = {
    id: "meta",
    puzzleRating: 600,
    dailyGoal: 10,
    dailyCount: 0,
    dailyDate: dayKey(new Date()),
    streak: 0,
  };
  await db.put("puzzleMeta", fresh);
  return fresh;
}

export async function recordAttempt(
  puzzle: PuzzleRecord,
  solved: boolean,
  practiceMode: boolean,
): Promise<PuzzleMeta> {
  const db = await progressDb();
  const meta = await getPuzzleMeta();
  let rating = meta.puzzleRating;
  if (!practiceMode) {
    rating = updatePuzzleRating(meta.puzzleRating, puzzle.rating, solved);
  }
  const next: PuzzleMeta = {
    ...meta,
    puzzleRating: rating,
    dailyCount: meta.dailyCount + 1,
    dailyDate: dayKey(new Date()),
  };
  if (next.dailyCount >= next.dailyGoal && meta.dailyCount < meta.dailyGoal) {
    next.streak = meta.streak + 1;
  }
  await db.put("puzzleMeta", next);
  await db.put("puzzleAttempts", {
    id: `${puzzle.id}-${Date.now()}`,
    puzzleId: puzzle.id,
    solved,
    date: Date.now(),
    userRatingAfter: rating,
  });
  await scheduleReview(puzzle.id, "puzzle", solved);
  return next;
}

/** Attempted puzzle ids, newest first, without repeats. */
async function recentPuzzleIds(): Promise<string[]> {
  const db = await progressDb();
  const all = await db.getAll("puzzleAttempts");
  return [...new Set(all.sort((a, b) => b.date - a.date).map((a) => a.puzzleId))];
}

export async function selectPuzzle(opts: {
  puzzles: PuzzleRecord[];
  userRating: number;
  themes?: string[];
}): Promise<PuzzleRecord | null> {
  return choosePuzzle({
    ...opts,
    due: await getDueReviews("puzzle"),
    recent: await recentPuzzleIds(),
  });
}
