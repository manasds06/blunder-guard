# What ML to build next

Written 2026-12-24. **Recommendation: a blunder-risk model**, which predicts how likely a player of your rating is to blunder in the position in front of you. Approved, built, tested on unseen November games and added to the app the same day; results are in [BLUNDER_RISK.md](./BLUNDER_RISK.md).

## What was measured first

### 1. How strong the bots really are

750 games with [`ml/match.py`](../ml/match.py), 30 per pairing, from level openings played once with each colour. Ratings are anchored to Stockfish's weakest `UCI_Elo` setting (1320). **This is an engine scale, not a Lichess or Chess.com rating.** Full numbers: [`elo-20261224.json`](../ml/results/elo-20261224.json).

| Bot (label in the app) | Measured | 95% interval |
|---|---|---|
| Stockfish-style 400 | 1443 | 1356 to 1561 |
| Stockfish-style 600 | 1621 | 1497 to 1787 |
| Stockfish-style 800 | 1754 | 1618 to 1938 |
| Stockfish-style 1000 | 1945 | 1788 to 2176 |
| Stockfish-style 1200 | 1988 | 1826 to 2224 |
| Rex (800) | 2116 | 1954 to 2433 |
| Bala (1200) | 1950 | 1802 to 2159 |
| Vera (1000) | 1911 | 1748 to 2138 |
| Human-like 600 | 929 | 741 to 1080 |
| Human-like 1000 | 942 | 804 to 1045 |
| Human-like 1400 | 928 | 826 to 1006 |
| Human-like 1900 | 951 | 840 to 1042 |
| Random moves | 673 | 499 to 790 |

- **The Stockfish-style bots are much stronger than their labels.** The "400" beat Stockfish 1320 by 65% to 35%. They choose among Stockfish's top lines, and those lines come from a nearly full-strength search.
- **The human-like bot's rating setting did not measurably change its strength.** Neighbouring settings scored 45% to 52% against each other. A likely reason, not yet tested, is that sampling from the whole move distribution lets in a few terrible moves per game at every rating.
- Limits: the intervals are 200 to 480 points wide, and the app's bots think for a fixed time, so a busy computer makes them a little weaker. The reference Stockfish levels came out closer together than their names suggest (2200 measured 1868).

### 2. Whether blunders can be predicted

A blunder here is a move that costs 20 or more points of win probability. Training: 374,843 already-analysed September positions. Test: 26,475 October positions from 564 games, 8.0% of them blunders. Intervals resample whole games.

| Model | AUROC (0.5 = guessing) | Blunder rate in the riskiest 10% |
|---|---|---|
| Rating only | 0.584 | 11.6% |
| Simple facts: ratings, material, move number, evaluation | 0.791 | 24.1% |
| First network: board + facts, trained together | 0.742 | 20.8% |
| Simple facts, retrained on 90% of the games | 0.790 | 23.5% |
| Second network: a board-based correction on top of those facts | **0.816** | **27.3%** |

**The first network lost to simple facts** by 0.049. It saw the same facts plus the board, so the training was at fault. The second version freezes the facts model and learns only a correction, with its stopping point chosen on September games. It beat simple facts by **0.026 (95% interval 0.019 to 0.032)**.

Read that carefully: most of the signal is in the simple facts, the gain from the board is modest, it is one training seed, and October had already been used once for the first network. A final claim needs a fresh month. Scripts: [`pilot_blunder.py`](../ml/pilot_blunder.py), [`pilot_blunder_residual.py`](../ml/pilot_blunder_residual.py).

## The options

| Option | Learning | Resume | Effort | On this laptop | Verdict |
|---|---|---|---|---|---|
| Elo harness (7.0) | High: honest evaluation | Medium alone, needed for any strength claim | Done | 750 games in 9 minutes | **Built** |
| **Blunder-risk model** | High: rare events, calibration, strong baselines | High: a prediction a user sees, beating a fair baseline | Medium | Yes: labels are already here, the pilot trained in about 2 minutes | **Recommended** |
| Value head (7.2) | High: multi-task learning | Medium: Stockfish already does this in the app | Medium | Yes, but game results were not saved, so the data must be streamed again | Third |
| Policy on 2200+ games (7.1) | Medium: same method, new data | Medium | Medium | New data and a longer run | Later |
| Network-guided search (7.3) | Very high | High | High, and needs 7.1 and 7.2 first | Yes | Later, the best long-term goal |
| Larger human-move model | Low: the same again, bigger | Low to medium | Low, mostly waiting | Hours of training plus a large download | Not now |
| Make the human-like rating setting work | Medium: sampling and calibration | Medium: found and fixed with a measurement | Low | Yes: no training to start, try sampling settings in the harness | **Second** |

## Why the blunder-risk model

1. It fits the app's purpose. It can warn "players at your level often go wrong here" before a move, without giving the move away, and it can pick puzzles from positions you are likely to misplay.
2. The data is already on the laptop. No download is needed to build it, only for the final test month.
3. There is evidence that it works, and a baseline strong enough to make a win mean something.

## Plan if approved

1. Three seeds of the correction model, compared with simple facts and with a gradient-boosted tree. Choices are made on September games only.
2. Check calibration: when it says 20%, do about 20% blunder?
3. One final test on a month never used. This needs a Lichess download, so **ask first**.
4. Export to ONNX, run it beside the existing bot, and show the risk in the coach. Ship only if step 3 holds up.

**Stop rule:** if the gain over the best simple model is under 0.01 AUROC on the new month, ship the simple model and write up the negative result.

## Done since: bot labels

The Stockfish-style bots measured above were the old ones. They have been re-tuned against real players: see [BOT_RATINGS.md](./BOT_RATINGS.md).
