// Participation-Weighted VWAP Breakout — a pump.fun paper-trading bot for make.fun's
// pumpfun-replay/v2 harness (pumpfun-forward-6h, ranked by net PnL).
//
// IDEA (fresh for this entry, different from every prior sprint strategy —
// surge-pullback buy, early-strength momentum, dip-recovery off the running peak,
// dip-buy in the -35%..-15% band with no confirmation, momentum breakout ladder,
// deep-fall bounce sniper, dip-buy/mean-reversion sniper, and fresh-launch
// buy-pressure scalp): buy PARTICIPATION, not a price level, a bounce, or raw
// launch flow. A coin is bought only when, over a trailing 600-slot window, real
// traders are piling in with both count and SOL volume AND the price is holding
// above the volume-weighted average price those same trades paid (VWAP) while
// already up >= 12% from the window's start (V3 thresholds, adopted after
// grading V1/V2/V3 on the kit dev dataset — see README). The trigger is a cohort-level
// footprint — many buyers, real size, price above what the crowd paid — rather
// than one whale trade or a single price print.
//
// ENTRY — a coin is tracked from its CreateEvent (or first trade). On each batch
// its trailing 600-slot window is rebuilt from its TradeEvents. It is BOUGHT,
// 0.02 SOL, when ALL of these hold:
//   - age <= 1800 slots since creation (~12 min: still an early window)
//   - at least 12 trades in the window, the newest within the last 150 slots
//   - buy SOL volume >= 3x sell SOL volume in the window
//   - total window SOL volume >= 1.0 SOL (no dust)
//   - current price >= window VWAP + 2% (volume-weighted average price paid in-window)
//   - current price >= +12% vs the window-start price (oldest trade in-window)
// One buy per mint, decided once: sending the buy removes the coin from the
// candidate set even if the market rejects it. Max 5 open positions (harness
// cap); every buy respects the 1% of real-reserve size cap and available cash.
//
// EXIT — whole position, whichever comes first:
//   - take-profit at +40% over the entry fill price
//   - trailing exit: 15% below the peak once the peak since entry reached +25%
//   - stop-loss selling everything at -15%
//   - 9000-slot age exit (~60 min) so capital turns over toward the 20-coin bar
//
// DETERMINISM: every decision is a pure function of replay state (slots,
// reserves, fills, trade flow). No randomness, no clock, no network, no
// environment reads. All price comparisons are exact bigint cross-multiplications
// of virtual-reserve ratios — no floats in any threshold.

import { LAMPORTS_PER_SOL, runBot, type BuyInput, type OrderInput, type SellInput } from './vendor/makefun-bot.ts';

// ---- tunables (V3 — adopted: best dev net PnL of V1/V2/V3) ----
const STAKE_LAMPORTS = (LAMPORTS_PER_SOL * 20n) / 1000n; // 0.02 SOL per buy
const MIN_BUY_LAMPORTS = LAMPORTS_PER_SOL / 200n; // 0.005 SOL: smallest buy worth sending
const MAX_SLIPPAGE_BPS = 2000;
const WINDOW_SLOTS = 600; // trailing participation window (~4 min)
const BUY_MAX_AGE_SLOTS = 1800; // only buy coins created within the last ~12 min
const MIN_TRADES = 12; // trades in the window
const BUY_VOL_NUM = 3; // buy SOL volume >= 2x sell SOL volume in the window
const BUY_VOL_DEN = 1;
const MIN_WINDOW_SOL = LAMPORTS_PER_SOL; // 1.0 SOL total window volume
const MIN_GAIN_BPS = 1200; // price >= +12% vs the window-start price
const VWAP_MARGIN_BPS = 200; // price must clear VWAP by 2%
const RECENCY_SLOTS = 150; // the window's latest trade must be this fresh: the
// participation must be live, not 8 trades that all happened 500 slots ago
const TAKE_PROFIT_BPS = 4000; // +40% over the entry fill price
const TRAIL_ARM_BPS = 2500; // trailing arms once the peak since entry reached +25%
const TRAIL_GIVEBACK_BPS = 1500; // sell 15% below the peak
const STOP_LOSS_BPS = 1500; // -15% under entry
const AGE_EXIT_SLOTS = 9000; // ~60 min after the fill

interface WinTrade {
  slot: number;
  /** Post-trade virtual reserves (the price that trade left behind). */
  vq: bigint;
  vt: bigint;
  sol: bigint;
  tok: bigint;
  buy: boolean;
}

interface Cand {
  createSlot: number;
  /** Trades in arrival order; pruned to the trailing window each evaluation. */
  trades: WinTrade[];
}

interface Peak {
  /** Peak price vs entry, as a ratio num/den (entry unit price = cost/tokens). */
  num: bigint;
  den: bigint;
  entrySlot: number;
}

const candidates = new Map<string, Cand>();
/** Mints a buy was sent for: one decision each, never re-tried. */
const decided = new Set<string>();
const peaks = new Map<string, Peak>();
let nextBuyId = 1;

/** True iff price a >= price b * (10000 + bps) / 10000, prices as (vq, vt) pairs. */
function gainAtLeast(aVq: bigint, aVt: bigint, bVq: bigint, bVt: bigint, bps: number): boolean {
  // (aVq/aVt) / (bVq/bVt) >= (10000+bps)/10000
  // <=> aVq * bVt * 10000 >= bVq * aVt * (10000+bps)
  const left = aVq * bVt * 10000n;
  const right = bVq * aVt * BigInt(10000 + bps);
  return left >= right;
}

await runBot({
  onBatch(state, batch) {
    const { caps } = state.hello;
    const tx = state.txFeeLamports();
    let free = state.freeCashLamports();
    let slots = caps.max_open_positions - state.committedPositionCount();
    const orders: OrderInput[] = [];

    // ---- fold this batch's fills: record a peak when a buy fills ----
    // (Peaks of positions that are gone — sold, completed, flattened — are
    // dropped too, so a rejected sell never strands a position without a peak.)
    for (const mint of [...peaks.keys()]) {
      if (!state.positions.has(mint)) peaks.delete(mint);
    }
    for (const f of batch.fills) {
      if (f.side === 'buy' && f.status === 'filled' && !peaks.has(f.mint)) {
        peaks.set(f.mint, { num: 1n, den: 1n, entrySlot: f.slot });
      }
    }

    // ---- fold this batch's events into window state ----
    for (const e of batch.events) {
      if (e.event === 'CreateEvent') {
        if (!candidates.has(e.mint) && !decided.has(e.mint)) {
          candidates.set(e.mint, { createSlot: e.slot, trades: [] });
        }
      } else if (e.event === 'TradeEvent') {
        let c = candidates.get(e.mint);
        if (c === undefined) {
          if (decided.has(e.mint)) continue;
          // First seen through a trade: this trade's slot is the reference age.
          c = { createSlot: e.slot, trades: [] };
          candidates.set(e.mint, c);
        }
        c.trades.push({
          slot: e.slot,
          vq: BigInt(e.virtual_quote_reserves),
          vt: BigInt(e.virtual_token_reserves),
          sol: BigInt(e.sol_amount),
          tok: BigInt(e.token_amount),
          buy: e.is_buy,
        });
      } else if (e.event === 'CompleteEvent') {
        candidates.delete(e.mint);
        peaks.delete(e.mint);
      }
    }

    // ---- exits first: whole-position sells on held coins ----
    for (const [mint, holding] of state.positions) {
      const curve = state.curves.get(mint);
      if (curve === undefined || curve.complete) continue;
      const peak = peaks.get(mint);
      if (peak === undefined) continue;
      // Current price vs entry: r = (vq/vt) / (cost/tokens) = vq*tokens / (vt*cost).
      const curNum = curve.virtual_quote_reserves * holding.token_amount;
      const curDen = curve.virtual_token_reserves * holding.cost_lamports;
      // Update peak.
      if (curNum * peak.den > peak.num * curDen) {
        peak.num = curNum;
        peak.den = curDen;
      }
      const tp = curNum * 10000n >= curDen * BigInt(10000 + TAKE_PROFIT_BPS);
      const sl = curNum * 10000n <= curDen * BigInt(10000 - STOP_LOSS_BPS);
      const trailArmed = peak.num * 10000n >= peak.den * BigInt(10000 + TRAIL_ARM_BPS);
      const trailHit = trailArmed && curNum * peak.den * 10000n <= peak.num * curDen * BigInt(10000 - TRAIL_GIVEBACK_BPS);
      const aged = batch.slot - peak.entrySlot >= AGE_EXIT_SLOTS;
      if (tp || sl || trailHit || aged) {
        if (orders.length >= caps.max_orders_per_batch) break;
        const sell: SellInput = {
          side: 'sell',
          mint,
          token_amount: holding.token_amount,
          max_slippage_bps: MAX_SLIPPAGE_BPS,
        };
        orders.push(sell);
        // Peak stays: if this sell is rejected the position is still held and
        // the peak is needed again next batch; it is dropped when the position
        // itself disappears (cleanup at the top of onBatch).
      }
    }

    // ---- entries: participation-weighted VWAP breakout ----
    for (const [mint, c] of candidates) {
      if (orders.length >= caps.max_orders_per_batch) break;
      if (slots <= 0) break;
      if (decided.has(mint) || state.positions.has(mint)) {
        candidates.delete(mint);
        continue;
      }
      const curve = state.curves.get(mint);
      if (curve === undefined || curve.complete) {
        candidates.delete(mint);
        continue;
      }
      const age = batch.slot - c.createSlot;
      if (age > BUY_MAX_AGE_SLOTS) {
        candidates.delete(mint);
        continue;
      }
      // Prune the trailing window.
      const cutoff = batch.slot - WINDOW_SLOTS;
      while (c.trades.length > 0 && c.trades[0].slot < cutoff) c.trades.shift();
      const n = c.trades.length;
      if (n < MIN_TRADES) continue;
      // The flow must be live: the window's newest trade has to be recent.
      if (batch.slot - c.trades[n - 1].slot > RECENCY_SLOTS) continue;
      let buySol = 0n;
      let sellSol = 0n;
      let sumSol = 0n;
      let sumTok = 0n;
      for (const t of c.trades) {
        sumSol += t.sol;
        sumTok += t.tok;
        if (t.buy) buySol += t.sol;
        else sellSol += t.sol;
      }
      if (sumSol < MIN_WINDOW_SOL) continue;
      if (buySol * BigInt(BUY_VOL_DEN) < sellSol * BigInt(BUY_VOL_NUM)) continue;
      // Price holds above the window VWAP: vq/vt >= (sumSol/sumTok) * (1 + margin).
      if (curve.virtual_quote_reserves * sumTok * 10000n < sumSol * curve.virtual_token_reserves * BigInt(10000 + VWAP_MARGIN_BPS)) continue;
      // Price already up >= 8% vs the window-start price (oldest trade in-window).
      const first = c.trades[0];
      if (!gainAtLeast(curve.virtual_quote_reserves, curve.virtual_token_reserves, first.vq, first.vt, MIN_GAIN_BPS)) continue;
      const cap = state.maxBuyLamports(mint);
      if (cap < MIN_BUY_LAMPORTS) continue;
      const amount = cap < STAKE_LAMPORTS ? cap : STAKE_LAMPORTS;
      if (free < amount + tx) continue;
      // Explicit client_id: the shim assigns ids only after onBatch returns, so
      // the bot names its own buys to map their fills back to the mint.
      const clientId = `b${nextBuyId++}`;
      const buy: BuyInput = { side: 'buy', mint, quote_lamports: amount, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: clientId };
      orders.push(buy);
      decided.add(mint);
      candidates.delete(mint);
      free -= amount + tx;
      slots -= 1;
    }

    return orders;
  },
});
