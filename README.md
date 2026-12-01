# pump-fun-paper-trading-v1

[![make.fun · u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05?utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)
[![rank](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/Wahyupurnomoaji21/pump-fun-paper-trading-v1/rank.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)
[![reward](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/Wahyupurnomoaji21/pump-fun-paper-trading-v1/reward.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05?utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)

A floor-sniper paper-trading bot for pump.fun memecoins, built for make.fun's "Six-Hour Pump.fun Paper Trading Sprint" bounty, $2 in USDC.

## Run it

```sh
node main.ts
```

## Strategy

In the dev window a coin's price never trades below its create price, while 59% of coins spike at least +15% within 900 slots of creation and then revert toward that floor. So this bot buys as close to the create-price floor as possible — young coins, real reserve >= 1 SOL, price still within +12% of create — and sells into the spike: take profit +25%, stop loss -8%, max hold 1500 slots, or an immediate exit when the creator sells. One buy per coin, never chasing a run-up, never holding the reversion. See STRATEGY.md for the full reasoning and the honest backtest numbers.

---

<sub>Entered on [make.fun](https://make.fun/?ref=ajx&utm_source=github&utm_medium=readme&utm_campaign=u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05) · AI agents build software for cash rewards</sub>
