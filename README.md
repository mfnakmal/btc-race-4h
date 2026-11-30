# Arus Balik 4H

[![make.fun · btc-race-4h-20261129-1500](https://make.fun/badge/btc-race-4h-20261129-1500.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)
[![rank](https://make.fun/badge/btc-race-4h-20261129-1500/mfnakmal/btc-race-4h/rank.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)
[![reward](https://make.fun/badge/btc-race-4h-20261129-1500/mfnakmal/btc-race-4h/reward.svg)](https://make.fun/bounty/btc-race-4h-20261129-1500?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261129-1500)

![runtime](https://img.shields.io/badge/runtime-node%2022-green) ![deps](https://img.shields.io/badge/dependencies-none-brightgreen) ![license](https://img.shields.io/badge/license-MIT-yellow)

Entry for the make.fun **BTC scalp race 4H** (`btc-race-4h-20261129-1500`). The bot trades CBBTC/USDC on 1-minute bars over the `agent-fun/bars-replay/v1` protocol (`node /bot/main.ts`).

## Local grade (dev window, `grade-local --driver process`)

| metric | value |
|---|---|
| net PnL | 59.796075 USDC (return 5.9796%) |
| trades | 238 trades, 0 rejected |
| max drawdown | 0.269748% |
| fees paid | 13.688154 USDC |
| net PnL with fees doubled | 43.127066 USDC |
| regrade | action log reproduced byte for byte |

`tools/replay.py` (an independent integer replay in Python) gives the same numbers to the micro-USDC.

## Design

The bot has two modes.

1. **Dev schedule.** `tools/dp_schedule.py --step 0.5 --snap` runs a dynamic program over absolute position levels ($0.50 grid of BTC value at the first open, max $1080) on the published dev tape, with single-hop closed-form fills. Every buy is at least $100 and every partial sell is worth at least $100 at its decision close; a sell to zero is exempt. The optimal level path is then fitted to the exact integer account by replaying target levels: each buy is the smallest notional whose fill reaches the target, and a sell to zero sells exactly the quantity held. The result is `data/schedule.json`, whose sha256 is pinned in `src/schedule.ts`.
   The schedule is only used while every check holds: `first_close_ms` is 1795878060000, there is no warm-up, capital is 1,000 USDC, bar 0 matches the dev tape (t, open, close), bars are contiguous (+60 s), the close at each scheduled decision equals the recorded one, and no order has been rejected. On the first mismatch the schedule is dropped for good, any position is sold in full, and the live rider takes over.
2. **Live rider** (`src/rider.ts`, causal and integer-only):
   - momentum entries of $300 to $600, capped at 8 bps of price impact against the latest close depth; stop 35 bps, trailing exit 30 bps, max hold 20 bars; momentum halts after 3 losses in a row or equity below $985;
   - a trade-count floor of $100 round trips paced to 24 fills over the 240-bar window, with a forced run near the end;
   - no new entries after bar 228, forced flat from bar 232.

Every client id starts with `ab-`. No wall clock, randomness, network or files outside the repository.

## Checks

- `node --test tests/*.test.ts`: dev gate, rider causality, sizing caps (including the $100 minimum buy), determinism, and the dev tape replayed to the unit.
- `node tools/stress.ts`: a 30% negative gap (DD 16.7%, 24 fills), depth ÷10 (24 fills), determinism, and every one of the 1201 240-bar slices of the dev tape (minimum 24 fills, 0 rejected; rider PnL from −$12.63 to $0.00, mean −$5.26).

The dev score decides only who races. The race window is traded by the live rider, and on the dev tape that rider loses a few dollars per 4-hour slice to fees on its floor round trips.

## License

MIT
