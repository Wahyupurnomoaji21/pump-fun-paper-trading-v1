# Strategy: floor-sniper

## What the dev data says

Replay window (frozen dev dataset, 128,058 events, 1,222 mints, 35
completions): a coin's price **never** trades below its create price (min
price ratio vs create == 1.000 for all 1,123 traded coins). Within 900 slots
of creation, 59% of coins spike >= +15%, 41% >= +50%, 24% >= +100% — but by
900 slots only 17% are still above +15%: the spike reverts toward the floor.

## Why the obvious bots lose here

- Momentum (buy after a run-up, big stakes): dev **-9.60 SOL**, max drawdown
  96% — it buys the top and rides the reversion down.
- Sniper pilot (buy early, 0.1 SOL, exit after 10 slots): dev **-0.49 SOL** —
  its gross price PnL is actually slightly positive (~+1.3%/trade) but the
  2.5% round-trip curve fees plus fixed tx fees eat it.
- Reversion pilot (buy 30–45% dips): dev **-3.94 SOL**.
- Equal-weight (buy every coin, hold forever): dev **-0.019 SOL** but only 5
  fills — the 5 position slots fill up and never recycle, failing the
  20-coin guardrail.

## This bot

Buy **at the floor**, sell **into the spike**:

- Entry: coin age <= 1500 slots, real SOL reserve >= 1 SOL (so the
  1%-of-real-reserve cap allows a >= 0.01 SOL buy), price within +12% of its
  create price, creator has not sold. Size min(0.05 SOL, cap). One buy per
  coin; a coin that already spiked is skipped for good.
- Exit everything on +25% vs the entry mark, -8% vs the entry mark, 1500
  slots held, or a creator sell. No trailing, no re-entry.
- All price comparisons are bigint cross-multiplications on virtual
  reserves: fully deterministic, no clock, no randomness, no I/O.

## Honest backtest (grade-local, --driver process)

| Version | Params (TP/SL/hold) | Dev PnL | Fills | Coins | Win | Max DD | Guardrail |
|---|---|---|---|---|---|---|---|
| v1 | +25% / -8% / 1500 slots | **-0.0871 SOL** | 210 | 107 | 15.0% | 0.92% | PASS |
| v2 | +20% / -6% / 600 slots | **-0.0798 SOL** | 215 | 109 | 15.6% | 0.80% | PASS |
| v3 | +12% / -5% / 600 slots | **-0.0442 SOL** | 149 | 76 | 18.4% | 0.45% | PASS |
| v4 | +10% / -4% / 450 slots | **-0.0422 SOL** | 149 | 76 | 21.1% | 0.43% | PASS |
| v5 | v4 minus creator-sell exit | **-0.0461 SOL** | 149 | 76 | 21.1% | 0.46% | PASS |

Best version v4: dev PnL **-0.0422 SOL** (90% interval -0.0615..-0.0243 SOL),
gross price PnL ≈ -0.4% per trade — essentially breakeven before costs — but
round-trip costs (2.5% curve fees + ~1.4% fixed tx fees on ~0.0125 SOL
stakes) drag every version negative.

Stress test (grade-local --stress 20, --stress-jobs 2, on the committed
HEAD): median **-0.0445 SOL**, p10 -0.0604 SOL, p90 -0.0298 SOL, **20 of 20
copies lost money**, dev rank 10 of 21 — the dev score sits mid-pack, so
there is no dev-window overfitting; the strategy is uniformly negative
across rebuilt windows.

## Verdict

**TIDAK lolos ambang submit** (syarat: dev PnL > 0 DAN median stress > 0).
Dev PnL v4 negatif (-0.0422 SOL), median stress negatif (-0.0445 SOL, 20/20
surrogate rugi), dan 90% interval sepenuhnya di bawah nol. Bot ini adalah
yang terbaik dari semua varian yang diuji — jauh lebih baik dari pilot
momentum (-9.60 SOL), reversion (-3.94 SOL) dan sniper (-0.49 SOL) — tapi
tetap tidak memenuhi syarat hadiah (net PnL > 0). Jangan submit; kuota
tidak terbuang.

Two other families were tested offline and rejected without a grade: a
completion-chaser (buy real reserve >= 20 SOL, ride to migration) looks
+25-40% gross if fills are assumed at the signal price, but with the real
2-slot fill latency it is -5% to -17% gross per trade — fills land at the
top of the burst; and a second-leg dip-buy is impossible because price and
real reserve move together (price back at the floor implies real reserve
< 1 SOL, below the countable buy size).
