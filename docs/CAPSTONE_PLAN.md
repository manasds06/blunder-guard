# Capstone Plan — Manas-Bot (human-like neural bot)

**Status: done (trained 2026-11-26, shipped).** The rest of this page is the original plan, kept for reference. What was built differs in four ways:

| Plan | Built |
|---|---|
| One ~700-rated band (575–825) | One network for 600–2000, with the rating as an input |
| 2–5M positions | 3.2M positions from 56,011 September 2026 games |
| ≥40% top-1 | 40.9% on 4,298 October positions (Stockfish's best move: 36.8%) |
| `public/models/manas-bot.onnx` | `public/models/human-bot.onnx` (2 MB) |

Results are in the [README](../README.md), the reasoning in the [learning log](./LEARNING_LOG.md). The planned strength test became the Elo harness (`ml/match.py`). Still open: the owner's own 10-game "does it feel human" journal.

## Reality check

The target is **not** strength. It is *humanness* — a bot that misses the same tactics a ~700 misses. Success = “feels like my Chess.com opponents,” not “beats Stockfish.”

Estimated playing strength goal after training: **600–900 Elo**.

## Data

| Item | Choice |
|---|---|
| Source | Lichess games database (PGN, open license — document exact month dump in `ml/`) |
| Filter | Both players 575–825, Blitz/Rapid only, no bullet, no abandonments |
| Skip | First 5 plies; positions beyond ±10 pawns if evals present |
| Encoding | 8×8×17 planes (12 piece + side-to-move + 4 castling) |
| Volume | Target 2–5M (position, move) pairs |
| Split | By **game**, not by position (avoids leakage) |

## Model

- 6–8 residual conv blocks, 64 filters
- Policy head: v1 uses from/to 64×64 (simpler); optional upgrade to AlphaZero 1858-move encoding
- Loss: cross-entropy on the human move
- Metric: **top-1 accuracy** — aim ≥40% on held-out games (Maia-class is ~50%+)

## Export & browser

1. Export ONNX; verify PyTorch ↔ ONNX parity on 100 positions
2. Quantize if >10MB; target <10MB
3. Serve from `/public/models/manas-bot.onnx`
4. Infer with `onnxruntime-web` inside a **Web Worker** (same isolation as Stockfish)
5. `getMove`: encode → infer → mask illegal → **sample** with temperature ~1.0 (argmax feels robotic)
6. `evaluate`: throw `NotSupportedError` — hints fall back to Stockfish

## Evaluation protocol

1. Script 100 games vs Stockfish levels 400/600/800/1000 → estimate Elo
2. Owner plays 10 games and journals whether mistakes feel familiar
3. Write `docs/CAPSTONE_RESULTS.md`

## Sign-off checklist

- [ ] Owner approves this plan (data band, encoding, success metric)
- [x] Colab / GPU access confirmed (not needed: ~32 minutes on an M5 MacBook)
- [x] Training scripts under `ml/` implemented
- [x] Model file committed
- [x] `OnnxBotProvider` loads real weights (replace stub)

## Non-goals for v1

- ~~Multi-Elo conditional network (one net for many ratings) — later~~ (built in v1)
- Value head / self-play RL (moved to the strength track below)
- Training on the owner's own games (too few; wrong distribution)

## After v1: Strength Track

Once Manas-Bot (human-like ~700) ships, the same pipeline is reused to build **stronger** bots. Full plan: `plans/07-PHASE-strength-track.md`.

| Stage | What gets added | Rough target | Main ML lesson |
|---|---|---|---|
| 7.0 | Elo measurement harness (matches vs Stockfish levels) | — | Honest evaluation |
| 7.1 | Policy net trained on 2200+ games, bigger net | ~1600–2000 | Scaling, data quality |
| 7.2 | Value head (who's winning) | Same Elo, better judgement | Multi-task learning, distillation |
| 7.3 | MCTS search guided by the net | ~2000–2400 | Tree search, PUCT |
| 7.4 | Self-play RL **or** NNUE + alpha-beta | Higher; NNUE 2500+ possible | RL, or distillation + quantization |

Design choices in v1 that make this easier: keep the move encoding and data pipeline general (rating band is a parameter, not hard-coded), and keep the model architecture configurable (blocks/filters as arguments).
