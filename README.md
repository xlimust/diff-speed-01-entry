[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/xlimust/diff-speed-01-entry/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/xlimust/diff-speed-01-entry/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

# Diff two texts faster

Entry for the make.fun competition `diff-speed-01-run-20261126` (“Diff two texts faster”).

`main.ts` reads cases from `/input/cases.json` and writes answers to `/output/answers.json`.

`solve.js` exports `run(input)`, returning exactly the patch produced by makefun-diff 1.0.0 for `{old, new}`. It uses a dependency-free, flat-array Myers search with deletion-preferred tie-breaking identical to the reference semantics, and falls back to a node-based search when the edit distance exceeds its trace cap.
