# Dec-16 Relay

[![make.fun](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911/emasinves0-commits/pump-6h-dec16-relay/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911/emasinves0-commits/pump-6h-dec16-relay/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-16-46375911)

Paper-trading bot for the make.fun Pump.fun 6H Paper Sprint
(Dec 16): 10 SOL of paper money, six unseen hours of pump.fun
bonding-curve replay, ranked by net PnL after every fee. Only a
finish above holding cash is paid; guardrails demand round trips
on at least 20 coins and at most 50% drawdown.

## Idea

The money on this tape sits in graduations — coins whose real
reserve climbs toward ~85 SOL and whose price ends near 14.7x the
launch print. This bot hunts that right tail with broad,
crowd-gated entry coverage and refuses to scalp it away:

- **Entry sleeves** — accelerating momentum near the window high,
  a strict cap-table surge, dip-and-reclaim, second-wave reclaim,
  flush recovery, reserve-velocity recovery, and older runners
  near peak reserve. Every sleeve demands many distinct buyers,
  no dominant wallet, and a contained sell ratio; a launch guard
  and creator-sell blacklist keep bundle dumps out.
- **Earned sizing** — a 0.6 SOL initial stake, profit-gated
  pyramid adds as price steps up, stake target scaled by reserve
  depth (0.055 per SOL of reserve, capped at 3.0 SOL) and at a
  fraction of real reserve so exits stay liquid. The Dec-16
  revision raises exactly that cap: earlier relays stopped the
  pyramid at 2.2 SOL even on deep, proven flow.
- **Graduation-riding exits** — hard stop, a quarter tranche at
  +120%, a trailing stop armed at +70%, and deep into a
  profitable graduation the bot holds through completion instead
  of trailing out of the tail the ranking pays for.
- **Drawdown governor** — stakes scale down from 5% drawdown and
  entries stop at 15%, far inside the 50% guardrail.
- **Guardrail probes** — tiny round trips on deep, quiet curves
  keep the coin count ahead of the 20-coin bar.

## Measured on the dev tape

Seven overlapping 6h windows, local simulator, same harness as
the Dec-14/15 editions: mean **+2.545 SOL**, median +1.444,
worst window -0.150, 6/7 windows positive, max drawdown 6.8%,
at least 29 round-tripped coins per window. The Dec-15 sizing
(initial 0.5, cap 2.2) measured mean +2.413 / median +1.379 on
the same windows; wider caps (3.5+) were tested and rejected.

Deterministic by construction: no clock, no environment, no
randomness; identical input produces identical orders byte for
byte, under Node 22 and Bun alike.

## Layout

- `main.ts` — entrypoint; wires the strategy to the shim.
- `strategy.ts` — every trading decision and the tuned parameters.
- `vendor/makefun-bot.ts` — the kit's wire-protocol shim, as shipped.
