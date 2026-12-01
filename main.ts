// Six-Hour Pump.fun Paper Trading Sprint — floor-sniper bot.
// The grader runs `node /bot/main.ts`; the strategy lives in strategy.ts and
// the SDK shim is the kit's sdk/ts/makefun-bot.ts, vendored byte for byte in
// vendor/. The bot does no file I/O and reads no paths: everything it needs
// arrives over stdin as the hello handshake and the per-slot batches.

import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

await runBot(createStrategy(DEFAULT_PARAMS));
