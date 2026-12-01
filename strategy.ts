// Floor-sniper for pumpfun-replay/v2.
//
// Idea, from the dev window itself: in this dataset a coin's price NEVER
// trades below its create price (min price ratio vs create == 1.000 for all
// 1123 traded coins), while 59% of coins spike at least +15% within 900
// slots of creation and then revert toward the create price. So the edge,
// if any, is buying as close to the create-price floor as possible and
// selling into the spike — never chasing a run-up, never holding the
// reversion. Every earlier momentum attempt failed exactly by doing the
// opposite: buying late and large after the spike, then riding it back down
// (dev fills land ~15% above the signal price on a 2-slot latency).
//
// Rules:
//  - One buy per coin, only while it is young (<= 1500 slots since create),
//    only once its real SOL reserve reaches 1 SOL (so the 1%-of-real-reserve
//    size cap allows a >= 0.01 SOL buy), and only while its price is still
//    within +12% of its create price. A coin that already spiked is skipped
//    for good: chasing is what loses money here.
//  - Size is min(0.05 SOL, the size cap). Small stakes keep the fixed
//    per-order tx fee tolerable and let the 5 position slots recycle fast.
//  - Exit everything on: +25% vs the entry mark, -8% vs the entry mark,
//    1500 slots held, or a sell by the coin's creator. No trailing, no
//    re-entry: a coin is decided once, win or lose.
//  - All comparisons are bigint cross-multiplications on the virtual
//    reserves (price = virtual SOL / virtual tokens), so the bot is fully
//    deterministic: same input batches give the same orders, byte for byte.
//    No clock, no randomness, no environment, no file I/O.

import {
  runBot,
  type Batch,
  type BotState,
  type BuyInput,
  type OrderInput,
  type SellInput,
} from './vendor/makefun-bot.ts';

export interface Params {
  /** Largest single buy, lamports. */
  stakeLamports: bigint;
  /** Smallest buy worth sending (also the guardrail's round-trip floor). */
  minBuyLamports: bigint;
  /** Real SOL reserve a coin needs before it can be bought. */
  minRealLamports: bigint;
  /** Youngest window: max slots after creation to enter. */
  maxEntryAgeSlots: number;
  /** Max price vs create price at entry, basis points (11200 = +12%). */
  maxEntryRunupBps: bigint;
  /** Take profit vs entry mark, basis points. */
  tpBps: bigint;
  /** Stop loss vs entry mark, basis points. */
  slBps: bigint;
  /** Hard exit after this many slots held. */
  maxHoldSlots: number;
  /** Exit at once when the creator sells. */
  exitOnCreatorSell: boolean;
}

export const DEFAULT_PARAMS: Params = {
  stakeLamports: 50_000_000n,
  minBuyLamports: 10_000_000n,
  minRealLamports: 1_000_000_000n,
  maxEntryAgeSlots: 900,
  maxEntryRunupBps: 1000n,
  tpBps: 1000n,
  slBps: 400n,
  maxHoldSlots: 450,
  exitOnCreatorSell: true,
};

const BPS = 10_000n;
const BUY_SLIPPAGE_BPS = 10_000;
const SELL_SLIPPAGE_BPS = 10_000;
/** Forget coins this old (slots) once they hold no position: bounds memory. */
const PRUNE_AGE_SLOTS = 60_000;

interface Coin {
  mint: string;
  createdSlot: number;
  /** Virtual reserves at creation: the price floor reference. */
  createVq: bigint;
  createVt: bigint;
  creator: string;
  decided: boolean;
  creatorSold: boolean;
  coolUntil: number;
}

interface Held {
  mint: string;
  entryVq: bigint;
  entryVt: bigint;
  entrySlot: number;
}

/** Price ratio (current / reference) in basis points, bigint-exact. */
function priceBps(vq: bigint, vt: bigint, refVq: bigint, refVt: bigint): bigint {
  if (vt <= 0n || refVt <= 0n || refVq <= 0n) return 0n;
  return (vq * refVt * BPS) / (vt * refVq);
}

export function createStrategy(params: Params = DEFAULT_PARAMS) {
  const coins = new Map<string, Coin>();
  const held = new Map<string, Held>();
  const exiting = new Set<string>();

  function noteCreate(
    mint: string,
    slot: number,
    vq: bigint,
    vt: bigint,
    creator: string,
  ): Coin {
    let coin = coins.get(mint);
    if (coin === undefined) {
      coin = {
        mint,
        createdSlot: slot,
        createVq: vq,
        createVt: vt,
        creator,
        decided: false,
        creatorSold: false,
        coolUntil: 0,
      };
      coins.set(mint, coin);
    }
    return coin;
  }

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const orders: OrderInput[] = [];
      const { caps } = state.hello;
      const txFee = state.txFeeLamports();
      let free = state.freeCashLamports();
      let slots = caps.max_open_positions - state.committedPositionCount();

      // --- fold this batch's events into per-coin records -----------------
      for (const event of batch.events) {
        if (event.event === 'CreateEvent') {
          noteCreate(
            event.mint,
            event.slot,
            BigInt(event.virtual_sol_reserves),
            BigInt(event.virtual_token_reserves),
            event.creator,
          );
        } else if (event.event === 'TradeEvent') {
          let coin = coins.get(event.mint);
          if (coin === undefined) {
            const curve = state.curves.get(event.mint);
            if (curve === undefined) continue;
            // A coin first seen through a trade has no true create price;
            // use its earliest known reserves as the reference instead.
            coin = noteCreate(
              event.mint,
              curve.created_slot ?? curve.reserves_slot,
              curve.virtual_quote_reserves,
              curve.virtual_token_reserves,
              event.creator,
            );
          }
          if (
            !event.is_buy &&
            event.user === coin.creator &&
            coin.creator.length > 0
          ) {
            coin.creatorSold = true;
          }
        }
      }

      // --- exits first: free position slots before deciding entries -------
      for (const [mint, holding] of state.positions) {
        const entry = held.get(mint);
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete) continue;
        if (entry === undefined) {
          // A position whose entry mark we never recorded (should not
          // happen): adopt the current mark so exits still work.
          held.set(mint, {
            mint,
            entryVq: curve.virtual_quote_reserves,
            entryVt: curve.virtual_token_reserves,
            entrySlot: batch.slot,
          });
          continue;
        }
        if (exiting.has(mint)) continue;
        const coin = coins.get(mint);
        const ratio = priceBps(
          curve.virtual_quote_reserves,
          curve.virtual_token_reserves,
          entry.entryVq,
          entry.entryVt,
        );
        const agedOut = batch.slot - entry.entrySlot >= params.maxHoldSlots;
        const creatorDump =
          params.exitOnCreatorSell && coin !== undefined && coin.creatorSold;
        const takeProfit = ratio >= BPS + params.tpBps;
        const stopLoss = ratio <= BPS - params.slBps;
        if (!takeProfit && !stopLoss && !agedOut && !creatorDump) continue;
        const sell: SellInput = {
          side: 'sell',
          mint,
          token_amount: holding.token_amount,
          max_slippage_bps: SELL_SLIPPAGE_BPS,
        };
        if (orders.length >= caps.max_orders_per_batch) break;
        orders.push(sell);
        exiting.add(mint);
      }
      // A sell that filled removes the position; forget it so a later
      // re-buy of the same mint could not double-sell (we never re-buy).
      for (const mint of [...exiting]) {
        if (!state.positions.has(mint)) exiting.delete(mint);
      }
      // Positions that vanished (filled sell, or curve completed) drop
      // their entry mark — but keep a fresh buy's mark for a few slots so
      // the fill (2-slot latency) can land before the cleanup runs.
      for (const [mint, entry] of [...held.entries()]) {
        if (
          !state.positions.has(mint) &&
          !exiting.has(mint) &&
          batch.slot - entry.entrySlot > 10
        ) {
          held.delete(mint);
        }
      }

      // --- entries: buy near the floor, never chase -----------------------
      for (const event of batch.events) {
        if (orders.length >= caps.max_orders_per_batch) break;
        if (slots <= 0) break;
        const coin = coins.get(event.mint);
        if (coin === undefined || coin.decided) continue;
        if (batch.slot < coin.coolUntil) continue;
        const curve = state.curves.get(event.mint);
        if (curve === undefined || curve.complete) {
          if (curve?.complete) coin.decided = true;
          continue;
        }
        if (coin.creatorSold) {
          coin.decided = true;
          continue;
        }
        const age = batch.slot - coin.createdSlot;
        if (age < 0 || age > params.maxEntryAgeSlots) {
          if (age > params.maxEntryAgeSlots) coin.decided = true;
          continue;
        }
        if (curve.real_quote_reserves < params.minRealLamports) continue;
        const runup = priceBps(
          curve.virtual_quote_reserves,
          curve.virtual_token_reserves,
          coin.createVq,
          coin.createVt,
        );
        if (runup <= 0n || runup > BPS + params.maxEntryRunupBps) {
          if (runup > BPS + params.maxEntryRunupBps) coin.decided = true;
          continue;
        }
        const cap = state.maxBuyLamports(event.mint);
        if (cap < params.minBuyLamports) continue;
        const amount =
          cap < params.stakeLamports ? cap : params.stakeLamports;
        if (free < amount + txFee) continue;
        const buy: BuyInput = {
          side: 'buy',
          mint: event.mint,
          quote_lamports: amount,
          max_slippage_bps: BUY_SLIPPAGE_BPS,
        };
        orders.push(buy);
        coin.decided = true;
        held.set(event.mint, {
          mint: event.mint,
          entryVq: curve.virtual_quote_reserves,
          entryVt: curve.virtual_token_reserves,
          entrySlot: batch.slot,
        });
        free -= amount + txFee;
        slots -= 1;
      }

      // --- prune stale coins (slot-driven only: deterministic) ------------
      if (coins.size > 4000) {
        for (const [mint, coin] of coins) {
          if (
            batch.slot - coin.createdSlot > PRUNE_AGE_SLOTS &&
            !state.positions.has(mint)
          ) {
            coins.delete(mint);
          }
        }
      }

      return orders;
    },
  };
}
