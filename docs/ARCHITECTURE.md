# Architecture — Blunder Guard

Living document. Updated every phase.

## Phase 1 — Board + Elo bots

### High-level

```
[PlayScreen] → useChessGame → EngineProvider (interface)
                                  ↑
                          StockfishProvider
                                  ↑
                     Web Worker (/engine/stockfish.js)
```

### Key patterns

| Pattern | Where | Why |
|---|---|---|
| **Strategy** | `lib/engine/provider.ts` | Bots are interchangeable; Phase 6 neural bot plugs in with zero UI changes |
| **Adapter** | `lib/engine/stockfish.ts` | Only module that speaks UCI / owns the Worker |
| **Command queue** | `StockfishProvider.enqueue` | One search at a time per worker |
| **Repository** | `lib/storage/local.ts` | IndexedDB behind typed helpers |
| **Custom hook** | `hooks/useChessGame.ts` | Chess rules + bot turn loop live outside the board UI |

### Bot strength

- **1320–2000:** `UCI_LimitStrength` + `UCI_Elo`, movetime 800ms
- **400–1200:** score every legal move (20,000 nodes), then a weighted random pick, tuned to err as much as Lichess players at that rating ([how](./BOT_RATINGS.md))

### Persistence

Current game saved to IndexedDB (`games` store, id=`current`) so refresh resumes.

### Engine assets

- `/public/engine/stockfish.js` + `stockfish.wasm` — Stockfish.js 18 **lite single-threaded**
- No COOP/COEP headers required for v1

## Phase 2 — Live coach + pluggable LLM

### Calculate / explain split

```
User move → StockfishProvider.evaluate (local)
         → detector.ts → MistakeReport
         → [Explain] → /api/coach → LlmProvider (Claude | Gemini)
                                  ↘ template fallback
```

The API **rejects** requests missing engine fields. The LLM never sees a bare FEN without best move / eval / classification.

### LLM Strategy (`lib/llm/`)

| File | Role |
|---|---|
| `provider.ts` | `LlmProvider` interface |
| `claude.ts` | Anthropic adapter |
| `gemini.ts` | Google Gemini adapter |
| `index.ts` | Factory — `LLM_PROVIDER=claude\|gemini`, with cross-fallback if one key is missing |

Switch in UI via Settings → Coach LLM, or env `LLM_PROVIDER`. Model overrides: `ANTHROPIC_MODEL`, `GEMINI_MODEL`, `OLLAMA_MODEL`.

**Fully local:** `LLM_PROVIDER=ollama` + [Ollama](https://ollama.com) (`ollama pull llama3.2`). No API keys. If Ollama is down, templates still work.

### Hybrid cost control

1. Instant classifications: local eval swing thresholds (free)
2. Pre-move Blunder Check: depth-8 search, modal never reveals the better move
3. Rich Explain: LLM, cached (client IndexedDB + server LRU), max 20 LLM calls/session then templates

## Phase 3 — Puzzle trainer

```
/puzzles → choosePuzzle (SRS due first, then unseen near ±100 Elo)
        → recordAttempt → Elo update + Leitner SRS
```

- **Local bank** (`lib/puzzles/bank.ts`) ships about 300 puzzles so the feature works offline. `ml/mine_puzzles.py` finds them in real Lichess games: Stockfish confirms there is one winning move, and the human-move model estimates the difficulty.
- **Supabase/Prisma** optional: set `DATABASE_URL` and run `npm run import:puzzles -- path/to.csv`.
- Practice-by-theme mode never touches puzzle rating.
- Failed puzzles enter SRS intervals `[1, 3, 7]` days; solving the last one retires the puzzle.
- One format everywhere: `fen` is what the solver sees. Lichess rows (opponent's move first) are converted by `fromLichess()` in the API.

## Phase 4 — Analysis + accounts

```
PGN → parsePgn → Stockfish sweep (dedicated provider instance)
    → detector on user moves → top 3 mistakes → coach key lesson
```

- Eval graph is **White's perspective**, clamped ±5 pawns (mates at clamp).
- Auth via Supabase magic link when env keys exist; otherwise "Local mode".
- `lib/storage/sync.ts` queues offline writes (last-write-wins) for later cloud push.

## Phase 5 — Dashboard, openings, personalities

- **Dashboard** (`/dashboard`): average blunders in the last 5 games against the 5 before, one bar per game, puzzle rating, level, wins by opponent, recent games.
- **Openings** (`/openings`): Italian, anti-Sicilian, Scandinavian, KID-lite — drill by FEN/move order; SRS on misses.
- **Personalities**: `PersonalityWrapper` (Decorator) changes which moves a bot likes — aggressive / solid / speedy — without changing Elo caps.

## Phase 6 — Human-like bot (capstone)

```
FEN → human-encoding.ts (17 planes) → human-bot-worker.js (ONNX) → 4096 logits
    → mask illegal → sample → UCI
```

- `lib/engine/onnx-bot.ts` implements `EngineProvider`; it is the **Human-like** opponent and the Manas-Bot personality.
- The model is `public/models/human-bot.onnx` (0.5M parameters, 2 MB). If it can't load, the bot falls back to weak Stockfish and logs a warning.
- `human-encoding.test.ts` checks the TypeScript encoder against a fixture written by the Python one.
- Hints and the coach still use Stockfish (`evaluate` → `NotSupportedError`).
- Python side: `ml/prepare_data.py` → `train.py` → `eval_model.py` → `export_onnx.py`.

## Rules that keep game state right

- **Epochs.** `useChessGame` bumps a counter on new game, takeback and resign. A bot search or hint started before the bump is dropped when it returns, so a late answer can't change a game it no longer belongs to.
- **The coach feed is derived.** Verdicts are stored under the exact line of moves they judged, and the feed shows the ones on the current line. A takeback needs no cleanup.
- **Swings are capped at ±10 pawns**, so +15 → +12 isn't called a blunder. Walking into a forced mate always is.
- **One game record.** Results are saved by game id once the game ends and updated as the last verdicts arrive.

## Elo harness

`ml/match.py` plays bots against each other from 400 level openings, each played twice with colours swapped, and fits one rating per bot with 95% intervals (`ml/bgml/elo.py`). `ml/bgml/players.py` runs the app's bots on the app's own Stockfish.js file under Node, with the app's time limits.

## Blunder risk

`useRisk` runs on the player's turn: one 100,000-node search, 33 features (`lib/coach/risk.ts`), then boosted trees loaded from `public/models/blunder-trees.json`. The features mirror `ml/bgml/blunder.py`; `risk.test.ts` compares both on 80 real positions. See [BLUNDER_RISK.md](./BLUNDER_RISK.md).

## Design: light

The app shows trouble before it happens, as time of day. The board is a real 3D scene, and when your turn is risky the sun goes down: the shadows stretch and the page warms with it.

- **The board** (`lib/board3d`) is drawn with plain WebGL2, with no 3D library and no model files. The pieces are built in code (`geometry.ts`). Soft shadows come from averaging 144 pictures, each with the sun in a slightly different place, after which drawing stops until something changes (`scene.ts`). The page is the ground the board stands on, so its shadow falls across the page.
- **The squares** are 64 real buttons laid over the picture by the same camera (`camera.ts`, `Board.tsx`), so mouse, touch, keyboard, screen readers and tests all use ordinary page elements.
- **The sun** follows the blunder-risk model (`lib/coach/light.ts`). It drops sharply exactly at the alert level. It is never a number, because the model ranks well but its percentages run low. `TurnLight` says the same thing in words. `MoveList` and `ShadowStrip` show each turn as a shadow: the longer, the riskier.
- **Puzzles** stay in morning light, because a setting sun would hint at the answer.
- **Layout:** pages with a board share `.board-page`: the board on the left, what you need on the right (below it on a phone). On Play, the moves are always in view, clicking the opponent's name opens `BotSetup`, the sliders icon opens the settings, and `CoachDialog` pops up after each move. It sits beside the board, never on it, and doesn't block the next move.
- **Fallback:** without WebGL2, or with "Flat 2D board" in the settings, `FlatBoard` draws a normal board.
- **Type:** Instrument Sans throughout.
