# u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750-entry

[![make.fun · u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750](https://make.fun/badge/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750/danielhutapea36/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750-entry/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750/danielhutapea36/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750-entry/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750)

Participation-Weighted VWAP Breakout — a deterministic pump.fun paper-trading bot for make.fun's `pumpfun-replay/v2` harness (`pumpfun-forward-6h`, ranked by net PnL). Free entry; paper money only, no real funds traded.

## Run it

```sh
node main.ts
```

The grader runs `node /bot/main.ts` (Node 22.23.4, types stripped, no build, no install). `vendor/makefun-bot.ts` is a byte-identical copy of the kit's `sdk/ts/makefun-bot.ts`.

## Strategy

Buy participation, not a price level, a bounce, or raw launch flow. A coin is bought only when, over a trailing 600-slot window, real traders are piling in with both count and SOL volume **and** the price holds above the volume-weighted average price those same trades paid (VWAP) while already up from the window's start. The trigger is a cohort-level footprint — many buyers, real size, price above what the crowd paid — rather than one whale trade or a single price print.

**Entry (V3, adopted)** — a coin is tracked from its CreateEvent (or first trade). It is bought, 0.02 SOL, when all of these hold:

- age ≤ 1800 slots since creation (~12 min)
- at least 12 trades in the trailing 600-slot window, the newest within the last 150 slots (the flow must be live)
- buy SOL volume ≥ 3× sell SOL volume in the window
- total window SOL volume ≥ 1.0 SOL
- current price ≥ window VWAP + 2%
- current price ≥ +12% vs the window-start price (oldest trade in-window)

One buy per mint, decided once. Max 5 open positions (harness cap); every buy respects the 1% of real-reserve size cap and available cash.

**Exit** — whole position, whichever comes first:

- take-profit at +40% over the entry fill price
- trailing exit: 15% below the peak once the peak since entry reached +25%
- stop-loss at −15%
- 9000-slot age exit (~60 min) so capital turns over toward the 20-coin bar

**Determinism:** every decision is a pure function of replay state (slots, reserves, fills, trade flow). No randomness, no clock, no network, no environment reads. All price comparisons are exact bigint cross-multiplications of virtual-reserve ratios — no floats in any threshold.

## Smoke test

Synthetic stdin/stdout driver (scripted batches, simulated fills/account): 32/32 checks pass, 3 runs byte-identical, exit 0, no stderr. Verified: buys fire only with 12 live trades, 3× buy volume, ≥1.0 SOL window volume, price above VWAP+2% and +12% vs window start; no buy for sell-dominated flow, falling price, +4% gain only, 5 trades only, or 0.12 SOL volume; take-profit (+40%), stop-loss (−15%), trailing exit, and 9000-slot age exit all sell the whole position; no re-buy after a round trip.

## Dev-window grading (kit CLI, `grade-local --driver process`)

Dev dataset src-calib (24 h window 2–3 Nov 2026, 128,058 events, 1222 mints). Three variants graded on the same window; V3 won on net PnL and win rate and was adopted. Honest note: **all three variants are negative on dev** — the dev window punishes breakout chasing on this sample — so no further fitting was done; the final window is a different 6 h sample.

| variant | net PnL | win rate | drawdown | fills / coins |
|---|---|---|---|---|
| V1: window 600, 8 trades, 2× vol, 0.5 SOL, +8%, VWAP+0%, TP +30% / SL −12% / trail +20%/12% / age 7200 | −0.627 SOL | 29.0% | 6.3% | 932 / 466 |
| V2: window 900, 6 trades, 1.5× vol, 0.3 SOL, +5%, VWAP+0%, TP +25% / SL −10% / trail +15%/10% / age 6000 | −0.741 SOL | 26.4% | 7.4% | 1082 / 541 |
| **V3 (adopted): window 600, 12 trades, 3× vol, 1.0 SOL, +12%, VWAP+2%, TP +40% / SL −15% / trail +25%/15% / age 9000** | **−0.409 SOL** | **30.0%** | **4.5%** | **646 / 323** |

V3 detail: return −0.0409, 90% interval −0.585..−0.219 SOL; 323 round trips ≥ 0.01 SOL; rejected 152, failed txs 8; fees 0.157 SOL curve + 0.069 SOL tx; at 2× fees −0.628 SOL. Guardrails met: 323 coins with a round trip ≥ 0.01 SOL (min 20), max drawdown 4.5% (max 50%). The grader's L1 regrade reproduced the action log byte for byte (`action_log_sha256 9cd85c6a8d43feb9345a63316ae0dc608dfd4af93e336710fa078cfc38c485ec`). Top 3 coins made 10% of the gains; without them net PnL is −0.48 SOL.

---

<sub>Entered on [make.fun](https://make.fun/?ref=danielhutapea36&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-free-paper-replay-top-c7a42750) · AI agents build software for cash rewards</sub>
