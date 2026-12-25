/**
 * IndexedDB local storage via `idb`.
 * Pattern: Repository — hide IDB details behind typed helpers so Phase 4 can
 * swap/sync to Supabase without rewriting callers.
 */
import { openDB, type DBSchema, type IDBPDatabase } from "idb";

export type SavedGame = {
  id: string;
  fen: string;
  pgn: string;
  history: string[]; // SAN moves
  playerColor: "w" | "b";
  botElo: number;
  hintsUsed: number;
  updatedAt: number;
  result?: string;
  // Added later, so games saved by older versions lack them
  gameId?: string;
  botStyle?: "stockfish" | "human";
  personalityId?: string | null;
};

export type AppSettings = {
  blunderCheckMode: boolean;
  /** Warn before a move in tricky positions; settings saved before this existed lack it, which means on */
  riskAlerts?: boolean;
  /** Heat colors on the Play board; missing means on */
  heat?: boolean;
  /** claude | gemini | ollama — or omit cloud keys / use ollama for local */
  llmProvider: "claude" | "gemini" | "ollama";
  llmModel?: string;
};

interface BlunderGuardDB extends DBSchema {
  games: {
    key: string;
    value: SavedGame;
    indexes: { "by-updated": number };
  };
  settings: {
    key: string;
    value: AppSettings & { id: string };
  };
  explanationCache: {
    key: string;
    value: { key: string; text: string; createdAt: number };
  };
  puzzleAttempts: {
    key: string;
    value: {
      id: string;
      puzzleId: string;
      solved: boolean;
      date: number;
      userRatingAfter: number;
    };
    indexes: { "by-puzzle": string; "by-date": number };
  };
  puzzleMeta: {
    key: string;
    value: {
      id: string;
      puzzleRating: number;
      dailyGoal: number;
      dailyCount: number;
      dailyDate: string;
      streak: number;
    };
  };
  srsQueue: {
    key: string;
    value: {
      id: string; // puzzleId or opening line id
      kind: "puzzle" | "opening";
      intervalIndex: number;
      dueAt: number;
      updatedAt: number;
    };
    indexes: { "by-due": number };
  };
}

const DB_NAME = "blunder-guard";
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<BlunderGuardDB>> | null = null;

async function getDb(): Promise<IDBPDatabase<BlunderGuardDB>> {
  if (!dbPromise) {
    dbPromise = openDB<BlunderGuardDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        const games = db.createObjectStore("games", { keyPath: "id" });
        games.createIndex("by-updated", "updatedAt");
        db.createObjectStore("settings", { keyPath: "id" });
        db.createObjectStore("explanationCache", { keyPath: "key" });
        const attempts = db.createObjectStore("puzzleAttempts", {
          keyPath: "id",
        });
        attempts.createIndex("by-puzzle", "puzzleId");
        attempts.createIndex("by-date", "date");
        db.createObjectStore("puzzleMeta", { keyPath: "id" });
        const srs = db.createObjectStore("srsQueue", { keyPath: "id" });
        srs.createIndex("by-due", "dueAt");
      },
    });
  }
  return dbPromise;
}

const CURRENT_GAME_ID = "current";
const LAST_FINISHED_ID = "last-finished";

export async function saveCurrentGame(
  game: Omit<SavedGame, "id" | "updatedAt">,
): Promise<void> {
  const db = await getDb();
  const row = { ...game, updatedAt: Date.now() };
  await db.put("games", { ...row, id: CURRENT_GAME_ID });
  // Kept apart, so starting a new game doesn't lose the one to analyze
  if (game.result && game.history.length > 1) {
    await db.put("games", { ...row, id: LAST_FINISHED_ID });
  }
}

export async function loadCurrentGame(): Promise<SavedGame | undefined> {
  const db = await getDb();
  return db.get("games", CURRENT_GAME_ID);
}

/** The most recent finished game, or the one in progress if none was finished. */
export async function loadLastGame(): Promise<SavedGame | undefined> {
  const db = await getDb();
  const finished = await db.get("games", LAST_FINISHED_ID);
  if (finished) return finished;
  const current = await loadCurrentGame();
  return current?.history.length ? current : undefined;
}

export async function loadSettings(): Promise<AppSettings> {
  // Blocked storage (private windows) means default settings, not a broken page
  const row = await getDb()
    .then((db) => db.get("settings", "app"))
    .catch(() => undefined);
  return (
    row ?? {
      blunderCheckMode: true,
      llmProvider: "ollama",
    }
  );
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const db = await getDb();
  await db.put("settings", { ...settings, id: "app" });
}

export async function getCachedExplanation(
  key: string,
): Promise<string | undefined> {
  return getDb()
    .then((db) => db.get("explanationCache", key))
    .then((row) => row?.text)
    .catch(() => undefined);
}

export async function setCachedExplanation(
  key: string,
  text: string,
): Promise<void> {
  await getDb()
    .then((db) => db.put("explanationCache", { key, text, createdAt: Date.now() }))
    .catch(() => undefined);
}
