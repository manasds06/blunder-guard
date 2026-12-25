# Blunder-risk model

Question: a player rated R is about to move. How likely is their move to cost 20 or more points of win probability?

**Status, 2026-12-24:** passed its final test on unseen November games and runs in the app, from [`blunder-trees.json`](../public/models/blunder-trees.json). On your turn it may say "Tricky position: players at this level often slip here." It never hints at a move, and it can be turned off in settings.

## Final test

One run, after the model was frozen in git: 83,751 positions from 1,741 November 2026 games. 8.3% were blunders.

| Model | AUROC | 95% interval | Gain over trees | Blunders in the riskiest 10% |
|---|---|---|---|---|
| Facts only | 0.802 | 0.797 to 0.808 | -0.017 (-0.020 to -0.015) | 27.4% |
| **Trees (shipped)** | **0.819** | 0.814 to 0.824 | - | **29.6%** |
| Network, for information | 0.827 | 0.822 to 0.833 | +0.008 (+0.007 to +0.010) | 31.0% |

Both pass marks were met: at least 0.80, and better than facts alone with the whole interval on one side. The network's gain stayed under the 0.01 bar.

**The percentages ran low again:** about 6.7% predicted, 8.3% happened, at every rating level. The ranking of positions holds up but the numbers do not, so the app shows an alert and no percentage.

## In the app

The alert appears above the level that marked the riskiest 10% of September positions.

| Where the evaluation comes from | AUROC | Alert shown | Blunders when shown |
|---|---|---|---|
| Lichess's deep search | 0.811 | 9.0% of positions | 26.6% |
| The app's search (100,000 nodes) | 0.785 | 12.0% | 21.7% |
| Same, with one rating for both players | 0.785 | 12.2% | 22.5% |

Measured on 4,000 October positions. The app's quicker search costs some accuracy, but a flagged position is still nearly three times as risky as an average one. Part of the drop may be a side effect of the labels, which come from the same Lichess evaluations.

- Risky positions come in runs, so after an alert the next two turns stay quiet. In 32 games between the human-like model and the app's bots, that meant about 2 alerts per game instead of 4.
- The app also shows the risk of every turn as light. On the November games, players blundered in 1.8% of the "clear" positions, 12.7% where the light was "fading" and 30.9% where the sun was "low".
- The app does not know your rating, so it uses the bot's level.
- It stays silent for the first five half-moves and when one side is more than 10 pawns ahead, because the model never trained on those.
- Most blunders come without an alert: on November games it would have caught 33%. No alert does not mean safe.

## Choosing the model

37,843 September positions from 773 games that no model trained on. 7.1% are blunders. Intervals resample whole games.

| Model | AUROC (0.5 = guessing) | Gain over trees | Blunders in the riskiest 10% |
|---|---|---|---|
| Facts: ratings, move number, evaluation, material | 0.802 | -0.019 | 24.6% |
| **Trees: facts + chess features** | **0.821** (0.813 to 0.830) | - | **26.6%** |
| Network correcting the trees, average of 3 seeds | 0.830 (0.821 to 0.839) | +0.009 (+0.007 to +0.011) | 26.9% |

**The trees were chosen.** The rule set beforehand was that a network must win by 0.01. It won by 0.009: a real gain, the same for every seed, but too small to justify a second model in the browser. Most of what the pilot network had learned from the board, 18 hand-made features capture too.

What the trees use most: the current evaluation, by far. Then rating, move number, whether queens are on, and the opponent's available checks.

## Are the percentages right? (before the final test)

On the September games, yes: in the group it called 15.2% risky, 15.2% blundered; at 5.2%, 4.9% did.

On October it ran low: 6.9% predicted, 8.0% happened. October was already used in the pilot, so it is a rehearsal and not a test, but the gap needs watching. If the new month shows it too, the app should show levels such as "tricky position", not percentages.

## How it was made

- 374,843 analysed September positions from 7,727 games, split by game: 80% to train, 10% to decide when to stop, 10% to compare models.
- 33 inputs, all known before the move is played. Clock time is left out because the app has no clock.
- Boosted trees written in NumPy ([`boost.py`](../ml/bgml/boost.py)), so nothing had to be installed and the browser can run them from a 249 KB file.
- The network starts from the human-move model and learns only a correction, using tree predictions on games those trees had not seen.
