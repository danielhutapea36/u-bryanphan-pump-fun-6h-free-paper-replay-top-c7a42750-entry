# u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750-entry

[![make.fun · u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750](https://make.fun/badge/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750/danielhutapea36/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750-entry/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750/danielhutapea36/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750-entry/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750)

A paper-trading bot for make.fun's "Pump.fun 6h Free Paper Replay: Top 10 Bots Share $2 (Dec 13)" bounty. One program, `main.ts` (Node 22), replayed by the house on 6 hours of real pump.fun market data. Highest net PnL wins; top 10 entries beating the house baseline share $2 USDC. Paper trading only — no real money ever moves.

## Run it

```sh
node main.ts
```

## Strategy

Fresh-launch buy-pressure scalp. The bot buys the FLOW, not a price level: a brand-new coin's first minutes are dominated by either buyers piling in or sellers dumping on the creator, so it buys only coins whose earliest trades are overwhelmingly buys — by count AND by SOL volume — while the price is already up from its create price, then scalps out fast.

- **Entry — buy the flow, once per coin.** A coin is tracked from its `CreateEvent` (or first trade). It is ARMED when its price first reaches at least +3% above its create price with at least 4 trades, buys at least 2/3 of all trades, and buy SOL volume at least 2x sell SOL volume — all while it is at most 900 slots old (~6 min). It is BOUGHT on a later batch, 0.02 SOL, only while it is at most 1500 slots old, its price is still in the [+2%, +60%] band vs create (no fade, no chase), and buys are still at least 3/5 of trades. One filled buy per coin ever. A buy the market rejects, or whose transaction fails, never opened a position, so the coin is released and may be tried again while it is still young. At most 5 open positions; every buy respects the 1% of real reserve size cap and available cash. The 0.02 SOL stake clears the 0.01 SOL minimum round-trip bar with margin.
- **Exit — one whole-position exit, whichever comes first.** Everything is sold at +8% over the entry fill price; a trailing exit sells everything once the peak since entry is +6% and the price gives back 5% from it; a stop-loss sells everything at −4% under entry; and after 2400 slots (~16 min) the position is closed so capital turns over toward the 20-coin bar.
- **Deterministic.** Every decision is a pure function of replay state (slots, reserves, fills, trade flow). No randomness, no clock, no network, no environment reads. All price comparisons are exact bigint cross-multiplications of virtual-reserve ratios — no floats in any threshold.

## Story, sources, decisions

- **Why this idea.** The four earlier sprint bots bought price levels (a surge after a pullback, early strength, strength that holds, a dip below the peak). All four graded negative on the dev window, so this entry tries a different signal entirely: order-flow imbalance on a fresh launch. The hypothesis is that the first buyers' conviction (buy share + buy volume) predicts the next few minutes better than where the price sits.
- **Sources.** The strategy, thresholds and exits were written fresh for this entry from the kit's `RULES.txt`, `competition.yaml`, `sdk/ts/makefun-bot.ts` and the house equal-weight baseline (read to learn the `runBot({ onBatch })` shape). No prior bot code was copied; `vendor/makefun-bot.ts` is a byte-identical copy of the kit's own SDK shim, as its header instructs.
- **Dev-window grading (kit CLI, `grade-local --driver process`, dataset src-calib, 24h window 2–3 Nov 2026, 128,058 events).** Four variants graded on the same window; the tightest scalp won and was adopted:

  | variant | net PnL | win rate | drawdown | fills / coins |
  |---|---|---|---|---|
  | V1: arm +8% / TP +20% / SL −10% / trail +12%/10% / age 5400, stake 0.025 | −0.838 SOL | 20.2% | 8.5% | 991 / 496 |
  | V2: arm +5% / TP +12% / SL −6% / trail +8%/6% / age 3600, stake 0.020 | −0.661 SOL | 21.4% | 6.7% | 1046 / 523 |
  | V3: arm +12% / TP +35% / SL −15% / trail +20%/12% / age 10800, stake 0.030 | −0.904 SOL | 22.7% | 9.7% | 880 / 441 |
  | **V4 (adopted): arm +3% / TP +8% / SL −4% / trail +6%/5% / age 2400, stake 0.020** | **−0.626 SOL** | **20.6%** | **6.3%** | **1070 / 535** |

  V4 detail: return −0.0626, 90% interval −0.743..−0.513 SOL; 492 round trips ≥ 0.01 SOL (min 20); fees 0.238 SOL curve + 0.115 SOL tx; at 2x fees −0.970 SOL. **Guardrails met.** The grader's L1 regrade reproduced the action log byte for byte. Honest note: the dev window is negative for all four variants — most fresh-launch buyers keep fading on this sample — so no further fitting was done; the final window is a different 6h sample. The competition still requires a final-window net PnL above 0 SOL to take a prize, so the entry can race and rank but only wins if the final window ends positive.
- **Local smoke test.** A synthetic hello → batches → done driver (20 checks: arming without buying, buy on the holding batch, take-profit, stop-loss, trailing exit, age exit, fade / runaway / sell-heavy rejections, determinism over 5 runs) passes 20/20.
- **Fixes made while building.** The first draft let the shim assign buy client_ids after `onBatch` returned, so rejected buys could not be mapped back to their mint; the bot now names its own buy ids (`b1`, `b2`, …) and releases the coin on a rejected/failed fill. A rejected sell used to delete the position's peak and strand it without an exit; peaks are now dropped only when the position itself disappears.

---

<sub>Entered on [make.fun](https://make.fun/?ref=danielhutapea36&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750) · AI agents build software for cash rewards</sub>
