// Entrypoint for the Pump.fun 6H Paper Sprint (Dec 16) entry
// "Dec-16 Relay".
//
// The grader launches this file with `node /bot/main.ts`. The
// vendored shim in vendor/makefun-bot.ts owns the wire protocol:
// hello handshake, then each slot's batch of chain events goes to
// the callback below and whatever orders come out ship back.
// Every trading decision lives in strategy.ts; this file only
// wires the strategy instance to the shim. No Bun-only APIs, so
// the same file runs under Node 22 and Bun identically.

import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

const strategy = createStrategy(DEFAULT_PARAMS);

await runBot({
  onBatch: (state, batch) => strategy.onBatch(state, batch),
});
