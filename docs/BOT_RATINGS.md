# How the bots got honest ratings

2026-12-24. The Stockfish-style bots labelled 400 to 1200 were far too strong. They are now tuned so that a bot labelled R gives away as much per move as a real Lichess player rated R.

## The problem

The old bots picked among Stockfish's top 2 to 5 moves. Those are nearly all good moves, so the bots almost never made a real mistake.

| Label | Old bot erred like a player rated about | New bot, on games it was not tuned on |
|---|---|---|
| 400 | not measured | 477 |
| 600 | 1914 | 647 |
| 800 | 2048 | 1009 |
| 1000 | 2588 | 996 |
| 1200 | 2453 | 1107 |

Values above 2000 or below 600 are extrapolated: the data has players from 600 to 2000. The "new" column tunes on half of the games and checks on the other half. The shipped values use all of the games and are slightly smoothed.

## The yardstick

*Win probability given away per move*: the chance of winning before the move minus the chance after it, using Lichess's formula.

- **Human curve:** about 375,000 analysed moves from September 2026 games. It falls from 7.3% at 600 to 3.3% at 2000.
- **Bots:** 1,414 positions from 490 October games. Human and bot moves are judged by the same Stockfish search.

Stockfish's own Elo scale could not be the target. Random moves measured 673 on it in one run and 246 in another, so "400" has no fixed meaning there.

## How a bot picks a move now

1. Score every legal move with a small search of 20,000 nodes. Counting nodes instead of time makes the bot equally strong on a slow phone and a fast laptop.
2. Pick at random, favouring good moves: weight = exp(−value given up ÷ temperature). A higher temperature means a weaker bot.
3. Personalities multiply the weight of captures and checks (Rex ×3, Vera ×⅓). Their temperature is corrected so that style does not change the number of mistakes.

"Value" is win probability plus a little for material and quick mates. The first version lacked that extra and drifted in won games, because every move looked like a 99% win.

## Check: do they play in the right order?

480 games with [`ml/match.py`](../ml/match.py), on Stockfish's scale. Read the order and the gaps, not the exact numbers.

| Bot | Measured | 95% interval |
|---|---|---|
| Stockfish 1400 | 1294 | 1201 to 1372 |
| 1200 | 1246 | 1158 to 1317 |
| 1000 | 1047 | 887 to 1183 |
| Vera (1000) | 1059 | 892 to 1206 |
| 800 | 906 | 756 to 1017 |
| Rex (800) | 918 | 734 to 1060 |
| 600 | 827 | 663 to 972 |
| Bala (600) | 885 | 698 to 1058 |
| 400 | 685 | 514 to 835 |

Every level beat the one below it. The new 400 lost all 30 games to the old 400.

## Limits

- Matching how much players give away is not proof of an equal rating. Only games against rated people would show that.
- 400 is an extrapolation.
- The 1400 to 2000 bots use Stockfish's own limiter and were left alone. They erred like players rated 1323, 1587, 1998 and 1750, so 1800 and 2000 are hard to tell apart.
- The bots' mistakes are still random, not human. The Human-like bot is better at that, but its rating setting does not change its strength.

Rerun: `python calibrate_bots.py --collect`, then `python calibrate_bots.py`. Numbers: [calibration](../ml/results/bot-calibration-20261224.json), [matches](../ml/results/elo-tuned-20261224.json).
