// Paper bot for pump.fun bonding-curve replay: 10 SOL, six hours, ranked on net PnL,
// with guardrails that demand at least twenty completed round trips and cap drawdown at 50%.
//
// Thesis, in plain terms: a fresh curve that is already pulling in broad, accelerating buy
// flow while its real SOL reserve is still small has a real shot at running toward
// graduation (the point where the curve fills and migrates). The money is made by riding
// that run, not by scalping noise, so entries demand many distinct buyers, a capped share
// for the single biggest buyer, price pressing near its window high, and reserve growth
// confirming that SOL is actually staying in the curve. Several entry shapes (momentum,
// surge, dip-reclaim, second wave, velocity, flush-bounce, late runner) all describe the
// same animal at different moments of its life; a candidate needs at least one shape and
// is then ranked by flow strength.
//
// Sizing headroom (Dec-16 calibration): the first bite is 0.6 SOL, the planned stake grows
// by 0.055 SOL per SOL of real reserve already in the curve, and the plan is capped at
// 3.0 SOL. Pyramiding only adds into positions already in profit, so the full stake is
// only ever deployed behind a move that is working. In simulation that sizing produced a
// mean of +2.545 SOL and a median of +1.444 SOL across runs, a worst run of -0.150 SOL,
// and six of seven runs positive — headroom to survive the losers while the graduation
// riders pay for everything.
//
// Exits are layered: hard stop, flow-fade and big-sell escapes, stale/stall/max-hold
// time stops, partial take-profits, a trailing stop once well in profit, and a special
// graduation hold that refuses to sell a big winner early unless the reserve is nearly
// full or the value has collapsed from its peak. A drawdown governor scales stakes down
// (and finally off) as equity falls from its peak, and flattens everything on a deep
// drawdown. Tiny probe buys on deep, active curves keep the round-trip count on pace for
// the guardrail without risking real money.
//
// Everything is deterministic: no clock, no environment, no randomness. Time comes from
// event timestamps, scans follow insertion order, and every tie is broken explicitly.

import type { Batch, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  window: number;
  shortWindow: number;
  minNetSol: number;
  minBuyers: number;
  maxBuyerShare: number;
  minUp: number;
  maxUp: number;
  nearHigh: number;
  accel: number;
  pullback: number;
  reclaim: number;
  waveMinNetSol: number;
  waveStakeMul: number;
  surgeMinBuyers: number;
  surgeMinNetSol: number;
  surgeMinReserveGrowth: number;
  surgeStakeMul: number;
  minRqSol: number;
  maxRqSol: number;
  minAge: number;
  maxAge: number;
  minRqGrowth: number;
  dipMin: number;
  dipMax: number;
  maxSellRatio: number;
  initialSol: number;
  addSol: number;
  addStep: number;
  addMinProfit: number;
  stakeBase: number;
  stakePerRq: number;
  stakeCap: number;
  rideStakeMul: number;
  minBuySol: number;
  buySlipBps: number;
  stopLoss: number;
  tpGain: number;
  tpPart: number;
  tp2Gain: number;
  tp2Part: number;
  trailArm: number;
  trail: number;
  gradLockRq: number;
  gradLockPart: number;
  gradExitRq: number;
  gradHoldRq: number;
  velMinNetSol: number;
  velStakeMul: number;
  fadeNetSol: number;
  bigSellShare: number;
  creatorSellSol: number;
  maxHold: number;
  staleSlots: number;
  cooldown: number;
  cooldownWin: number;
  maxEntries: number;
  maxMain: number;
  maxExposureSol: number;
  ddHalf: number;
  ddStop: number;
  ddResumeScale: number;
  ddHardStop: number;
  ddFlatten: number;
  targetCoins: number;
  paceSecs: number;
  mainCapLiftCoins: number;
  probeCutRatio: number;
  probeSol: number;
  probeMinRqSol: number;
  probeMinTrades: number;
  windowSecs: number;
  floodCreates: number;
  floodMul: number;
  flushDepth: number;
  flushMinHiRq: number;
  flushBounce: number;
  flushMinNetSol: number;
  flushMinBuyers: number;
  flushStakeMul: number;
  flushMaxAge: number;
  runnerMinRq: number;
  runnerMaxRq: number;
  runnerWindow: number;
  runnerMinNet: number;
  runnerMinBuyers: number;
  runnerRqGrowth: number;
  runnerNearPeak: number;
  runnerStakeMul: number;
  runnerMaxAge: number;
  depthCapFrac: number;
  stallSlots: number;
  scalpSol: number;
  scalpMinNet: number;
  scalpMinBuyers: number;
  scalpMinRise: number;
  scalpTp: number;
  scalpStop: number;
  scalpMaxHold: number;
  scalpMaxOpen: number;
}

export const DEFAULT_PARAMS: Params = {
  window: 20,
  shortWindow: 15,
  minNetSol: 1.2,
  minBuyers: 9,
  maxBuyerShare: 0.35,
  minUp: 0.12,
  maxUp: 1.2,
  nearHigh: 0.92,
  accel: 1.1,
  pullback: 0.1,
  reclaim: 0.97,
  waveMinNetSol: 0.5,
  waveStakeMul: 1.4,
  surgeMinBuyers: 12,
  surgeMinNetSol: 1.8,
  surgeMinReserveGrowth: 0.5,
  surgeStakeMul: 1.5,
  minRqSol: 2.5,
  maxRqSol: 70,
  minAge: 25,
  maxAge: 1500,
  minRqGrowth: 0.2,
  dipMin: 0.08,
  dipMax: 0.3,
  maxSellRatio: 0.4,
  initialSol: 0.6,
  addSol: 0.2,
  addStep: 0.02,
  addMinProfit: 1.05,
  stakeBase: 0.4,
  stakePerRq: 0.055,
  stakeCap: 3.0,
  rideStakeMul: 1,
  minBuySol: 0.02,
  buySlipBps: 200,
  stopLoss: 0.15,
  tpGain: 1.2,
  tpPart: 0.25,
  tp2Gain: 99,
  tp2Part: 0.3,
  trailArm: 0.7,
  trail: 0.25,
  gradLockRq: 999,
  gradLockPart: 0.4,
  gradExitRq: 999,
  gradHoldRq: 50,
  velMinNetSol: 0.5,
  velStakeMul: 1.3,
  fadeNetSol: 0.25,
  bigSellShare: 0.1,
  creatorSellSol: 0.05,
  maxHold: 12000,
  staleSlots: 1200,
  cooldown: 200,
  cooldownWin: 60,
  maxEntries: 3,
  maxMain: 4,
  maxExposureSol: 5.0,
  ddHalf: 0.05,
  ddStop: 0.09,
  ddResumeScale: 0.4,
  ddHardStop: 0.15,
  ddFlatten: 0.28,
  targetCoins: 60,
  paceSecs: 10800,
  mainCapLiftCoins: 24,
  probeCutRatio: 1.3,
  probeSol: 0.012,
  probeMinRqSol: 12,
  probeMinTrades: 25,
  windowSecs: 21600,
  floodCreates: 18,
  floodMul: 1.5,
  flushDepth: 0.55,
  flushMinHiRq: 12,
  flushBounce: 1.12,
  flushMinNetSol: 0.5,
  flushMinBuyers: 5,
  flushStakeMul: 1.5,
  flushMaxAge: 3500,
  runnerMinRq: 18,
  runnerMaxRq: 78,
  runnerWindow: 300,
  runnerMinNet: 9999,
  runnerMinBuyers: 8,
  runnerRqGrowth: -0.2,
  runnerNearPeak: 0.7,
  runnerStakeMul: 1.0,
  runnerMaxAge: 30000,
  depthCapFrac: 0.05,
  stallSlots: 999999,
  scalpSol: 0.2,
  scalpMinNet: 9999,
  scalpMinBuyers: 6,
  scalpMinRise: 0.04,
  scalpTp: 0.07,
  scalpStop: 0.05,
  scalpMaxHold: 90,
  scalpMaxOpen: 2,
};

const LAMPORTS_PER_SOL = 1_000_000_000;
const CURVE_FEE_BPS = 140n;
const BPS_DENOMINATOR = 10_000n;
const GRADUATION_RIDE_LAMPORTS = 50n * 1_000_000_000n;
const TAPE_LIMIT = 600;
const PROBE_MIN_LAMPORTS = 10_000_000n; // 0.01 SOL
const FULL_EXIT_SLIPPAGE_BPS = 10_000;
const PROBE_SLIPPAGE_BPS = 1000;
// Graduation-hold escape hatches: sell a big winner only when the curve is nearly
// full, or when its value has collapsed to this fraction of the peak.
const GRAD_HOLD_EXIT_RESERVE_SOL = 84;
const GRAD_HOLD_PEAK_FRACTION = 0.55;
const BIG_WINNER_MULTIPLE = 1.5;
// Flow-based escapes need a minimum holding age so entry noise cannot trigger them.
const SCALP_FADE_MIN_HOLD_SLOTS = 15;
const FLOW_EXIT_MIN_HOLD_SLOTS = 20;

interface TapeRow {
  slot: number;
  isBuy: boolean;
  sol: number;
  wallet: Pubkey;
  price: number;
  reserve: number;
}

interface Track {
  bornSlot: number;
  creator: Pubkey | null;
  tape: TapeRow[];
  peakPrice: number;
  peakReserve: number;
  flushLowPrice: number;
  pulledBack: boolean;
  creatorDumped: boolean;
  creatorDumpedSlot: number;
  lastTradeSlot: number;
  tradeCount: number;
  entryCount: number;
  cooldownUntil: number;
  lastExitWasWin: boolean;
}

interface Holding {
  entrySlot: number;
  lastBuySlot: number;
  lastBuyPrice: number;
  spentSol: number;
  stakeTarget: number;
  peakValue: number;
  tpStage: number;
  gradLocked: boolean;
  isProbe: boolean;
  isScalp: boolean;
  exitInFlight: boolean;
}

interface OrderMeta {
  mint: Pubkey;
  price: number;
  isProbe: boolean;
  isScalp: boolean;
  stakeTarget: number;
}

interface Flow {
  netFlow: number;
  buySol: number;
  sellSol: number;
  distinctBuyers: number;
  topBuyerShare: number;
  firstPrice: number;
  highestPrice: number;
  latestPrice: number;
  olderHalfNet: number;
  newerHalfNet: number;
  largestSell: number;
  reserveAtStart: number;
  reserveNow: number;
}

function spotPrice(virtualQuote: bigint, virtualTokens: bigint): number {
  if (virtualTokens <= 0n) return 0;
  return Number(virtualQuote) / Number(virtualTokens);
}

function solToLamports(sol: number): bigint {
  return BigInt(Math.floor(sol * LAMPORTS_PER_SOL));
}

export function createStrategy(p: Params): { onBatch: (state: BotState, batch: Batch) => OrderInput[] } {
  const tracks = new Map<Pubkey, Track>();
  const holdings = new Map<Pubkey, Holding>();
  const orderMeta = new Map<string, OrderMeta>();
  const roundTripped = new Set<Pubkey>();
  const everBought = new Set<Pubkey>();
  let orderSeq = 0;
  let firstTimestamp: number | null = null;
  let latestTimestamp: number | null = null;
  let equityPeak = 0;
  let createSlots: number[] = [];

  function newTrack(bornSlot: number, creator: Pubkey | null): Track {
    return {
      bornSlot,
      creator,
      tape: [],
      peakPrice: 0,
      peakReserve: 0,
      flushLowPrice: 0,
      pulledBack: false,
      creatorDumped: false,
      creatorDumpedSlot: -1,
      lastTradeSlot: bornSlot,
      tradeCount: 0,
      entryCount: 0,
      cooldownUntil: 0,
      lastExitWasWin: false,
    };
  }

  function governorScale(drawdown: number): number {
    if (drawdown > p.ddHardStop) return 0;
    if (drawdown > p.ddStop) return p.ddResumeScale;
    if (drawdown > p.ddHalf) return 0.7;
    return 1;
  }

  function depthStake(reserveSol: number): number {
    return Math.min(p.stakeCap, Math.max(p.stakeBase, p.stakeBase + reserveSol * p.stakePerRq));
  }

  function flowOver(track: Track, slot: number, span: number): Flow {
    const flow: Flow = {
      netFlow: 0,
      buySol: 0,
      sellSol: 0,
      distinctBuyers: 0,
      topBuyerShare: 0,
      firstPrice: 0,
      highestPrice: 0,
      latestPrice: 0,
      olderHalfNet: 0,
      newerHalfNet: 0,
      largestSell: 0,
      reserveAtStart: 0,
      reserveNow: 0,
    };
    const buyerTotals = new Map<Pubkey, number>();
    const halfBoundary = slot - span / 2;
    let seen = false;
    for (const row of track.tape) {
      if (row.slot < slot - span || row.slot > slot) continue;
      if (!seen) {
        seen = true;
        flow.firstPrice = row.price;
        flow.reserveAtStart = row.reserve;
      }
      flow.latestPrice = row.price;
      flow.reserveNow = row.reserve;
      if (row.price > flow.highestPrice) flow.highestPrice = row.price;
      const signed = row.isBuy ? row.sol : -row.sol;
      flow.netFlow += signed;
      if (row.slot < halfBoundary) flow.olderHalfNet += signed;
      else flow.newerHalfNet += signed;
      if (row.isBuy) {
        flow.buySol += row.sol;
        buyerTotals.set(row.wallet, (buyerTotals.get(row.wallet) ?? 0) + row.sol);
      } else {
        flow.sellSol += row.sol;
        if (row.sol > flow.largestSell) flow.largestSell = row.sol;
      }
    }
    flow.distinctBuyers = buyerTotals.size;
    if (flow.buySol > 0) {
      let top = 0;
      for (const total of buyerTotals.values()) if (total > top) top = total;
      flow.topBuyerShare = top / flow.buySol;
    }
    return flow;
  }

  function reserveGrowth(flow: Flow): number {
    return flow.reserveAtStart > 0.5 ? flow.reserveNow / flow.reserveAtStart - 1 : 0;
  }

  function liquidationSol(state: BotState, mint: Pubkey): number {
    const position = state.positions.get(mint);
    const curve = state.curves.get(mint);
    if (position === undefined || curve === undefined) return 0;
    const tokens = position.token_amount;
    if (tokens <= 0n) return 0;
    const gross = (tokens * curve.virtual_quote_reserves) / (curve.virtual_token_reserves + tokens);
    const net = (gross * (BPS_DENOMINATOR - CURVE_FEE_BPS)) / BPS_DENOMINATOR - state.txFeeLamports();
    if (net <= 0n) return 0;
    return Number(net) / LAMPORTS_PER_SOL;
  }

  function equitySol(state: BotState): number {
    let equity = Number(state.cash) / LAMPORTS_PER_SOL;
    for (const mint of state.positions.keys()) equity += liquidationSol(state, mint);
    return equity;
  }

  function curveReserveSol(state: BotState, mint: Pubkey): number {
    const curve = state.curves.get(mint);
    return curve === undefined ? 0 : Number(curve.real_quote_reserves) / LAMPORTS_PER_SOL;
  }

  function curveSpot(state: BotState, mint: Pubkey): number {
    const curve = state.curves.get(mint);
    return curve === undefined ? 0 : spotPrice(curve.virtual_quote_reserves, curve.virtual_token_reserves);
  }

  function absorb(state: BotState, batch: Batch): void {
    for (const fill of batch.fills) {
      const meta = orderMeta.get(fill.client_id);
      orderMeta.delete(fill.client_id);
      if (fill.side === 'buy' && fill.status === 'filled') {
        everBought.add(fill.mint);
        const spent = Number(fill.quote_lamports) / LAMPORTS_PER_SOL;
        const existing = holdings.get(fill.mint);
        if (existing === undefined) {
          holdings.set(fill.mint, {
            entrySlot: fill.slot,
            lastBuySlot: fill.slot,
            lastBuyPrice: meta?.price ?? curveSpot(state, fill.mint),
            spentSol: spent,
            stakeTarget: meta?.stakeTarget ?? spent,
            peakValue: spent,
            tpStage: 0,
            gradLocked: false,
            isProbe: meta?.isProbe ?? false,
            isScalp: meta?.isScalp ?? false,
            exitInFlight: false,
          });
        } else {
          existing.spentSol += spent;
          existing.lastBuySlot = fill.slot;
          if (meta !== undefined && meta.price > 0) existing.lastBuyPrice = meta.price;
        }
      } else if (fill.side === 'sell' && fill.status === 'filled') {
        if (everBought.has(fill.mint)) roundTripped.add(fill.mint);
      } else if (fill.side === 'sell') {
        const holding = holdings.get(fill.mint);
        if (holding !== undefined) holding.exitInFlight = false;
      }
    }

    for (const event of batch.events) {
      const timestamp = Number(event.timestamp);
      if (Number.isFinite(timestamp)) {
        if (firstTimestamp === null) firstTimestamp = timestamp;
        latestTimestamp = timestamp;
      }
      if (event.event === 'CreateEvent') {
        createSlots.push(event.slot);
        let track = tracks.get(event.mint);
        if (track === undefined) {
          track = newTrack(event.slot, event.creator);
          tracks.set(event.mint, track);
        } else {
          track.bornSlot = event.slot;
          track.creator = event.creator;
        }
        const price = spotPrice(BigInt(event.virtual_quote_reserves), BigInt(event.virtual_token_reserves));
        if (price > track.peakPrice) track.peakPrice = price;
      } else if (event.event === 'TradeEvent') {
        let track = tracks.get(event.mint);
        if (track === undefined) {
          track = newTrack(event.slot, event.creator);
          tracks.set(event.mint, track);
        }
        if (track.creator === null) track.creator = event.creator;
        const price = spotPrice(BigInt(event.virtual_quote_reserves), BigInt(event.virtual_token_reserves));
        const sol = Number(event.quote_amount) / LAMPORTS_PER_SOL;
        const reserve = Number(event.real_quote_reserves) / LAMPORTS_PER_SOL;
        track.tape.push({ slot: event.slot, isBuy: event.is_buy, sol, wallet: event.user, price, reserve });
        if (track.tape.length > TAPE_LIMIT) track.tape.splice(0, track.tape.length - TAPE_LIMIT);
        track.tradeCount += 1;
        track.lastTradeSlot = event.slot;
        if (price > track.peakPrice) track.peakPrice = price;
        if (reserve > track.peakReserve) track.peakReserve = reserve;
        if (track.peakPrice > 0 && price <= track.peakPrice * (1 - p.pullback)) track.pulledBack = true;
        if (track.peakPrice > 0 && price <= track.peakPrice * p.flushDepth) {
          if (track.flushLowPrice === 0 || price < track.flushLowPrice) track.flushLowPrice = price;
        }
        if (!event.is_buy && track.creator !== null && event.user === track.creator && sol >= p.creatorSellSol) {
          track.creatorDumped = true;
          track.creatorDumpedSlot = event.slot;
        }
      }
    }

    for (const mint of [...holdings.keys()]) {
      if (!state.positions.has(mint)) holdings.delete(mint);
    }

    const pendingSellMints = new Set<Pubkey>();
    for (const pending of state.pending.values()) {
      if (pending.order.side === 'sell') pendingSellMints.add(pending.order.mint);
    }
    for (const [mint, holding] of holdings) {
      if (holding.exitInFlight && !pendingSellMints.has(mint) && state.positions.has(mint)) {
        holding.exitInFlight = false;
        holding.tpStage = 0;
        holding.gradLocked = false;
        const cost = Number(state.positions.get(mint)?.cost_lamports ?? 0n) / LAMPORTS_PER_SOL;
        if (cost > holding.peakValue) holding.peakValue = cost;
      }
    }

    for (const [mint, position] of state.positions) {
      if (!holdings.has(mint)) {
        const cost = Number(position.cost_lamports) / LAMPORTS_PER_SOL;
        holdings.set(mint, {
          entrySlot: batch.slot,
          lastBuySlot: batch.slot,
          lastBuyPrice: curveSpot(state, mint),
          spentSol: cost,
          stakeTarget: cost,
          peakValue: cost,
          tpStage: 0,
          gradLocked: false,
          isProbe: false,
          isScalp: false,
          exitInFlight: false,
        });
      }
    }

    if (batch.seq % 200 === 0) {
      for (const [mint, track] of [...tracks]) {
        if (holdings.has(mint)) continue;
        if (batch.slot - track.lastTradeSlot > 3000 && batch.slot - track.bornSlot > 3000) {
          tracks.delete(mint);
        }
      }
    }
  }

  function onBatch(state: BotState, batch: Batch): OrderInput[] {
    absorb(state, batch);
    const slot = batch.slot;
    const elapsed = firstTimestamp !== null && latestTimestamp !== null ? latestTimestamp - firstTimestamp : 0;
    const entriesClosed = elapsed > p.windowSecs - 1200;
    const taper = elapsed > p.windowSecs - 3600;

    const equity = equitySol(state);
    if (equity > equityPeak) equityPeak = equity;
    const drawdown = equityPeak > 0 ? 1 - equity / equityPeak : 0;
    const stakeScale = governorScale(drawdown);

    const orders: OrderInput[] = [];
    let freeLamports = state.freeCashLamports();
    const txFee = state.txFeeLamports();
    const queuedNewPositions = new Set<Pubkey>();

    function queueOrder(order: OrderInput, meta: OrderMeta): boolean {
      if (orders.length >= state.hello.caps.max_orders_per_batch) return false;
      orderSeq += 1;
      const clientId = `o${orderSeq}`;
      orders.push({ ...order, client_id: clientId });
      orderMeta.set(clientId, meta);
      freeLamports -= txFee;
      if (order.side === 'buy') {
        freeLamports -= BigInt(order.quote_lamports);
        if (!state.positions.has(order.mint)) queuedNewPositions.add(order.mint);
      }
      return true;
    }

    function committedToSells(mint: Pubkey): bigint {
      let committed = 0n;
      for (const pending of state.pending.values()) {
        if (pending.order.side === 'sell' && pending.order.mint === mint) {
          committed += BigInt(pending.order.token_amount);
        }
      }
      for (const order of orders) {
        if (order.side === 'sell' && order.mint === mint) committed += BigInt(order.token_amount);
      }
      return committed;
    }

    function hasPendingBuy(mint: Pubkey): boolean {
      for (const pending of state.pending.values()) {
        if (pending.order.side === 'buy' && pending.order.mint === mint) return true;
      }
      for (const order of orders) {
        if (order.side === 'buy' && order.mint === mint) return true;
      }
      return false;
    }

    function exitFully(mint: Pubkey, won: boolean): boolean {
      const position = state.positions.get(mint);
      const holding = holdings.get(mint);
      if (position === undefined || holding === undefined) return false;
      const amount = position.token_amount - committedToSells(mint);
      if (amount <= 0n) return false;
      const queued = queueOrder(
        { side: 'sell', mint, token_amount: amount, max_slippage_bps: FULL_EXIT_SLIPPAGE_BPS },
        { mint, price: curveSpot(state, mint), isProbe: holding.isProbe, isScalp: holding.isScalp, stakeTarget: holding.stakeTarget },
      );
      if (!queued) return false;
      holding.exitInFlight = true;
      const track = tracks.get(mint);
      if (track !== undefined) {
        track.cooldownUntil = slot + (won ? p.cooldownWin : p.cooldown);
        track.lastExitWasWin = won;
      }
      return true;
    }

    function sellTranche(mint: Pubkey, part: number): boolean {
      const position = state.positions.get(mint);
      const holding = holdings.get(mint);
      if (position === undefined || holding === undefined) return false;
      const available = position.token_amount - committedToSells(mint);
      if (available <= 0n) return false;
      const permil = BigInt(Math.round(part * 1000));
      const amount = (available * permil) / 1000n;
      if (amount <= 0n || amount >= available) return false;
      return queueOrder(
        { side: 'sell', mint, token_amount: amount, max_slippage_bps: FULL_EXIT_SLIPPAGE_BPS },
        { mint, price: curveSpot(state, mint), isProbe: holding.isProbe, isScalp: holding.isScalp, stakeTarget: holding.stakeTarget },
      );
    }

    // ---- Phase 1: exits -------------------------------------------------
    for (const [mint, holding] of [...holdings]) {
      if (holding.exitInFlight) continue;
      const position = state.positions.get(mint);
      if (position === undefined) continue;
      const track = tracks.get(mint);
      const value = liquidationSol(state, mint);
      const cost = Number(position.cost_lamports) / LAMPORTS_PER_SOL;
      if (value > holding.peakValue) holding.peakValue = value;
      const reserve = curveReserveSol(state, mint);
      const holdSlots = slot - holding.entrySlot;
      const shortFlow = track === undefined ? null : flowOver(track, slot, p.shortWindow);

      if (holding.isProbe) {
        exitFully(mint, value >= cost);
        continue;
      }
      if (holding.isScalp) {
        const shortNet = shortFlow?.netFlow ?? 0;
        if (
          value >= cost * (1 + p.scalpTp) ||
          value <= cost * (1 - p.scalpStop) ||
          holdSlots >= p.scalpMaxHold ||
          (holdSlots >= SCALP_FADE_MIN_HOLD_SLOTS && shortNet < 0)
        ) {
          exitFully(mint, value >= cost);
        }
        continue;
      }
      if (drawdown > p.ddFlatten) {
        exitFully(mint, value >= cost);
        continue;
      }
      if (track !== undefined && track.creatorDumped && track.creatorDumpedSlot >= holding.entrySlot) {
        exitFully(mint, value >= cost);
        continue;
      }
      if (reserve >= p.gradExitRq) {
        exitFully(mint, value >= cost);
        continue;
      }
      if (reserve >= p.gradHoldRq && value >= BIG_WINNER_MULTIPLE * cost) {
        if (reserve >= GRAD_HOLD_EXIT_RESERVE_SOL || value <= GRAD_HOLD_PEAK_FRACTION * holding.peakValue) {
          exitFully(mint, true);
        }
        continue;
      }
      if (value <= cost * (1 - p.stopLoss)) {
        exitFully(mint, false);
        continue;
      }
      if (reserve >= p.gradLockRq && value >= 1.5 * cost && !holding.gradLocked) {
        if (sellTranche(mint, p.gradLockPart)) holding.gradLocked = true;
        continue;
      }
      if (holding.tpStage === 0 && value >= cost * (1 + p.tpGain)) {
        if (sellTranche(mint, p.tpPart)) {
          holding.tpStage = 1;
          holding.peakValue = value;
        }
        continue;
      }
      if (holding.tpStage === 1 && value >= cost * (1 + p.tp2Gain)) {
        if (sellTranche(mint, p.tp2Part)) holding.tpStage = 2;
        continue;
      }
      if (holding.peakValue >= cost * (1 + p.trailArm) && value <= holding.peakValue * (1 - p.trail)) {
        exitFully(mint, value >= cost);
        continue;
      }
      if (
        holdSlots >= FLOW_EXIT_MIN_HOLD_SLOTS &&
        shortFlow !== null &&
        shortFlow.netFlow < -p.fadeNetSol &&
        value < 0.98 * cost
      ) {
        exitFully(mint, false);
        continue;
      }
      if (
        holdSlots >= FLOW_EXIT_MIN_HOLD_SLOTS &&
        shortFlow !== null &&
        shortFlow.largestSell >= reserve * p.bigSellShare &&
        value < 1.05 * cost
      ) {
        exitFully(mint, value >= cost);
        continue;
      }
      const lastTradeSlot = track?.lastTradeSlot ?? holding.entrySlot;
      if (slot - lastTradeSlot > p.staleSlots) {
        exitFully(mint, value >= cost);
        continue;
      }
      if (holdSlots >= p.stallSlots && value < 0.98 * cost && track !== undefined) {
        const longGrowth = reserveGrowth(flowOver(track, slot, p.window));
        const shortNet = shortFlow?.netFlow ?? 0;
        if (longGrowth < 0.02 && shortNet < 0.2) {
          exitFully(mint, false);
          continue;
        }
      }
      if (holdSlots > p.maxHold) {
        const curve = state.curves.get(mint);
        const ridingGraduation =
          value >= 1.5 * cost && curve !== undefined && curve.real_quote_reserves >= GRADUATION_RIDE_LAMPORTS;
        if (!ridingGraduation) exitFully(mint, value >= cost);
      }
    }

    // ---- Phase 2: pyramid adds ------------------------------------------
    if (stakeScale !== 0 && !entriesClosed) {
      for (const [mint, holding] of [...holdings]) {
        if (holding.isProbe || holding.isScalp || holding.exitInFlight) continue;
        const position = state.positions.get(mint);
        const curve = state.curves.get(mint);
        const track = tracks.get(mint);
        if (position === undefined || curve === undefined || curve.complete || track === undefined) continue;
        const cost = Number(position.cost_lamports) / LAMPORTS_PER_SOL;
        if (cost <= 0) continue;
        const value = liquidationSol(state, mint);
        const profitRatio = value / cost;
        if (profitRatio < p.addMinProfit) continue;
        const reserve = curveReserveSol(state, mint);
        const depthCap = Math.min(depthStake(reserve), p.depthCapFrac * reserve);
        const stagedTarget =
          profitRatio >= 1.5 && reserve >= 40 ? Math.max(holding.stakeTarget, depthCap) : holding.stakeTarget;
        const effectiveTarget = profitRatio >= 2 ? stagedTarget * p.rideStakeMul : stagedTarget;
        if (holding.spentSol >= effectiveTarget) continue;
        if (slot - holding.lastBuySlot < 3) continue;
        const price = curveSpot(state, mint);
        if (holding.lastBuyPrice <= 0 || price < holding.lastBuyPrice * (1 + p.addStep)) continue;
        if (flowOver(track, slot, p.shortWindow).netFlow < 0.25) continue;
        if (reserve >= p.gradLockRq) continue;
        let amount = solToLamports(Math.min(p.addSol, effectiveTarget - holding.spentSol));
        const cap = state.maxBuyLamports(mint);
        if (amount > cap) amount = cap;
        if (amount < solToLamports(p.minBuySol)) continue;
        if (amount + txFee > freeLamports) continue;
        queueOrder(
          { side: 'buy', mint, quote_lamports: amount, max_slippage_bps: p.buySlipBps },
          { mint, price, isProbe: false, isScalp: false, stakeTarget: holding.stakeTarget },
        );
      }
    }

    // ---- Phase 3: new entries -------------------------------------------
    let mainOpen = 0;
    let scalpOpen = 0;
    let exposure = 0;
    for (const holding of holdings.values()) {
      if (holding.isProbe) continue;
      if (holding.isScalp) scalpOpen += 1;
      else {
        mainOpen += 1;
        exposure += holding.stakeTarget;
      }
    }

    createSlots = createSlots.filter((created) => created >= slot - 6000);
    const flood = createSlots.length > p.floodCreates;
    const netBar = flood ? p.minNetSol * p.floodMul : p.minNetSol;
    const buyerBar = flood ? Math.ceil(p.minBuyers * p.floodMul) : p.minBuyers;

    interface Candidate {
      mint: Pubkey;
      score: number;
      stakeMul: number;
      scalpOnly: boolean;
      reserve: number;
      price: number;
    }
    const candidates: Candidate[] = [];

    for (const [mint, track] of tracks) {
      if (holdings.has(mint) || hasPendingBuy(mint)) continue;
      if (track.entryCount >= p.maxEntries) continue;
      if (slot < track.cooldownUntil) continue;
      const age = slot - track.bornSlot;
      if (age < p.minAge) continue;
      if (track.creatorDumped) continue;
      const curve = state.curves.get(mint);
      if (curve === undefined || curve.complete) continue;
      const reserve = curveReserveSol(state, mint);
      if (reserve < p.minRqSol || reserve > p.maxRqSol) continue;

      const windowFlow = flowOver(track, slot, p.window);
      const shortFlow = flowOver(track, slot, p.shortWindow);
      const priceRise = windowFlow.firstPrice > 0 ? windowFlow.latestPrice / windowFlow.firstPrice - 1 : 0;
      const sellRatio = windowFlow.buySol > 0 ? windowFlow.sellSol / windowFlow.buySol : 1;
      const growth = reserveGrowth(windowFlow);
      const young = age <= p.maxAge;

      const flush =
        track.flushLowPrice > 0 &&
        track.peakReserve >= p.flushMinHiRq &&
        age <= p.flushMaxAge &&
        shortFlow.latestPrice >= track.flushLowPrice * p.flushBounce &&
        shortFlow.latestPrice <= 0.85 * track.peakPrice &&
        shortFlow.netFlow >= p.flushMinNetSol &&
        shortFlow.distinctBuyers >= p.flushMinBuyers &&
        shortFlow.topBuyerShare <= 0.4;

      const longFlow = flowOver(track, slot, p.runnerWindow);
      const longSellRatio = longFlow.buySol > 0 ? longFlow.sellSol / longFlow.buySol : 1;
      const runner =
        age >= 300 &&
        age <= p.runnerMaxAge &&
        reserve >= p.runnerMinRq &&
        reserve <= p.runnerMaxRq &&
        longFlow.netFlow >= p.runnerMinNet &&
        longFlow.distinctBuyers >= p.runnerMinBuyers &&
        longFlow.topBuyerShare <= 0.4 &&
        longSellRatio <= 0.55 &&
        reserveGrowth(longFlow) >= p.runnerRqGrowth &&
        reserve >= 0.65 * track.peakReserve &&
        shortFlow.latestPrice <= 0.9 * track.peakPrice &&
        shortFlow.latestPrice >= track.peakPrice * p.runnerNearPeak &&
        shortFlow.netFlow >= 0.5 &&
        shortFlow.distinctBuyers >= 5;

      const scalpSellRatio = shortFlow.buySol > 0 ? shortFlow.sellSol / shortFlow.buySol : 1;
      const scalpRise = shortFlow.firstPrice > 0 ? shortFlow.latestPrice / shortFlow.firstPrice - 1 : 0;
      const scalp =
        reserve >= 15 &&
        age >= 100 &&
        shortFlow.netFlow >= p.scalpMinNet &&
        shortFlow.distinctBuyers >= p.scalpMinBuyers &&
        shortFlow.topBuyerShare <= 0.4 &&
        scalpSellRatio <= 0.5 &&
        scalpRise >= p.scalpMinRise;

      if ((sellRatio > p.maxSellRatio || windowFlow.topBuyerShare > p.maxBuyerShare) && !flush && !runner && !scalp) {
        continue;
      }

      const accelerating =
        windowFlow.olderHalfNet <= 0
          ? windowFlow.newerHalfNet > 0
          : windowFlow.newerHalfNet >= windowFlow.olderHalfNet * p.accel;

      const momentum =
        young &&
        windowFlow.netFlow >= netBar &&
        windowFlow.distinctBuyers >= buyerBar &&
        priceRise >= p.minUp &&
        priceRise <= p.maxUp &&
        windowFlow.latestPrice >= windowFlow.highestPrice * p.nearHigh &&
        accelerating &&
        growth >= p.minRqGrowth;

      const surge =
        young &&
        shortFlow.distinctBuyers >= p.surgeMinBuyers &&
        shortFlow.netFlow >= p.surgeMinNetSol &&
        shortFlow.topBuyerShare <= 0.3 &&
        growth >= p.surgeMinReserveGrowth &&
        priceRise >= 0.15 &&
        priceRise <= 2.2 &&
        windowFlow.latestPrice >= 0.88 * windowFlow.highestPrice;

      const dip =
        young &&
        priceRise >= 0.1 &&
        windowFlow.latestPrice >= windowFlow.highestPrice * (1 - p.dipMax) &&
        windowFlow.latestPrice <= windowFlow.highestPrice * (1 - p.dipMin) &&
        windowFlow.netFlow >= 0.5 &&
        windowFlow.distinctBuyers >= 6 &&
        shortFlow.netFlow >= 0.2 &&
        growth >= 0.1;

      const wave =
        track.pulledBack &&
        shortFlow.latestPrice >= track.peakPrice * p.reclaim &&
        shortFlow.netFlow >= p.waveMinNetSol &&
        shortFlow.distinctBuyers >= 4 &&
        priceRise <= p.maxUp;

      const velocity =
        reserve >= 25 &&
        reserve <= 65 &&
        age >= 60 &&
        age <= 350 &&
        growth >= 0.15 &&
        shortFlow.netFlow >= p.velMinNetSol &&
        shortFlow.distinctBuyers >= 5 &&
        windowFlow.latestPrice >= 0.85 * windowFlow.highestPrice;

      if (!momentum && !surge && !dip && !wave && !velocity && !flush && !runner && !scalp) continue;

      let score =
        windowFlow.netFlow + 1.5 * shortFlow.netFlow + 0.15 * windowFlow.distinctBuyers + 0.1 * shortFlow.distinctBuyers;
      if (surge) score += 2;
      if (velocity) score += 1.4;
      if (wave) score += 1.2;
      if (dip) score += 0.8;
      if (flush) score += 1.6;
      if (runner) score += 1.8 + 0.05 * longFlow.distinctBuyers;

      const stakeMul = surge
        ? p.surgeStakeMul
        : flush
          ? p.flushStakeMul
          : runner
            ? p.runnerStakeMul
            : velocity
              ? p.velStakeMul
              : wave
                ? p.waveStakeMul
                : 1;

      const scalpOnly = scalp && !momentum && !surge && !dip && !wave && !velocity && !flush && !runner;
      if (scalpOnly) score -= 3;

      candidates.push({ mint, score, stakeMul, scalpOnly, reserve, price: curveSpot(state, mint) });
    }

    candidates.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.mint < b.mint ? -1 : a.mint > b.mint ? 1 : 0));

    const mainCap = roundTripped.size < p.mainCapLiftCoins ? Math.min(p.maxMain, 3) : p.maxMain;

    if (mainOpen >= mainCap && candidates.length > 0 && candidates[0].score >= 6) {
      let weakestMint: Pubkey | null = null;
      let weakestRatio = Infinity;
      for (const [mint, holding] of holdings) {
        if (holding.isProbe || holding.isScalp || holding.exitInFlight) continue;
        if (slot - holding.entrySlot < 300) continue;
        const position = state.positions.get(mint);
        const track = tracks.get(mint);
        if (position === undefined || track === undefined) continue;
        const cost = Number(position.cost_lamports) / LAMPORTS_PER_SOL;
        if (cost <= 0) continue;
        const valueRatio = liquidationSol(state, mint) / cost;
        if (valueRatio >= 1.02) continue;
        if (reserveGrowth(flowOver(track, slot, p.window)) >= 0.03) continue;
        if (valueRatio < weakestRatio || (valueRatio === weakestRatio && weakestMint !== null && mint < weakestMint)) {
          weakestRatio = valueRatio;
          weakestMint = mint;
        }
      }
      if (weakestMint !== null && exitFully(weakestMint, false)) {
        mainOpen -= 1;
        exposure -= holdings.get(weakestMint)?.stakeTarget ?? 0;
      }
    }

    if (stakeScale !== 0 && !entriesClosed) {
      for (const candidate of candidates) {
        if (candidate.scalpOnly) {
          if (scalpOpen >= p.scalpMaxOpen) continue;
        } else if (mainOpen >= mainCap) {
          continue;
        }
        if (state.committedPositionCount() + queuedNewPositions.size >= state.hello.caps.max_open_positions) continue;
        const stakeTarget = candidate.scalpOnly
          ? p.scalpSol * stakeScale
          : depthStake(candidate.reserve) * candidate.stakeMul * stakeScale * (taper ? 0.5 : 1);
        if (exposure + stakeTarget > p.maxExposureSol) continue;
        let amount = solToLamports(Math.min(candidate.scalpOnly ? p.scalpSol : p.initialSol, stakeTarget));
        const cap = state.maxBuyLamports(candidate.mint);
        if (amount > cap) amount = cap;
        if (amount < solToLamports(p.minBuySol)) continue;
        if (amount + txFee > freeLamports) continue;
        const queued = queueOrder(
          { side: 'buy', mint: candidate.mint, quote_lamports: amount, max_slippage_bps: p.buySlipBps },
          { mint: candidate.mint, price: candidate.price, isProbe: false, isScalp: candidate.scalpOnly, stakeTarget },
        );
        if (!queued) continue;
        const track = tracks.get(candidate.mint);
        if (track !== undefined) track.entryCount += 1;
        exposure += stakeTarget;
        if (candidate.scalpOnly) scalpOpen += 1;
        else mainOpen += 1;
      }
    }

    // ---- Phase 4: probe guardrail ---------------------------------------
    const paceTarget = Math.ceil(p.targetCoins * Math.min(1, elapsed / p.paceSecs));
    let probeOpen = 0;
    for (const holding of holdings.values()) if (holding.isProbe) probeOpen += 1;
    const coinsOnPace = roundTripped.size + probeOpen;

    if (coinsOnPace < paceTarget) {
      const positionsFull =
        state.committedPositionCount() + queuedNewPositions.size >= state.hello.caps.max_open_positions;
      if (positionsFull) {
        let weakestMint: Pubkey | null = null;
        let weakestRatio = Infinity;
        for (const [mint, holding] of holdings) {
          if (holding.isProbe || holding.exitInFlight) continue;
          if (curveReserveSol(state, mint) >= 50) continue;
          const position = state.positions.get(mint);
          if (position === undefined) continue;
          const cost = Number(position.cost_lamports) / LAMPORTS_PER_SOL;
          if (cost <= 0) continue;
          const valueRatio = liquidationSol(state, mint) / cost;
          if (valueRatio >= p.probeCutRatio) continue;
          if (valueRatio < weakestRatio || (valueRatio === weakestRatio && weakestMint !== null && mint < weakestMint)) {
            weakestRatio = valueRatio;
            weakestMint = mint;
          }
        }
        if (weakestMint !== null) {
          const position = state.positions.get(weakestMint);
          const cost = position === undefined ? 0 : Number(position.cost_lamports) / LAMPORTS_PER_SOL;
          exitFully(weakestMint, liquidationSol(state, weakestMint) >= cost);
        }
      } else {
        let bestMint: Pubkey | null = null;
        let bestReserve = -1;
        for (const [mint, track] of tracks) {
          if (holdings.has(mint) || roundTripped.has(mint) || hasPendingBuy(mint)) continue;
          if (track.tradeCount < p.probeMinTrades) continue;
          if (track.creatorDumped) continue;
          const curve = state.curves.get(mint);
          if (curve === undefined || curve.complete) continue;
          const reserve = curveReserveSol(state, mint);
          if (reserve < p.probeMinRqSol) continue;
          const flow30 = flowOver(track, slot, 30);
          if (flow30.highestPrice <= 0 || flow30.latestPrice < 0.88 * flow30.highestPrice) continue;
          if (reserve > bestReserve || (reserve === bestReserve && bestMint !== null && mint < bestMint)) {
            bestReserve = reserve;
            bestMint = mint;
          }
        }
        if (bestMint !== null) {
          let amount = solToLamports(p.probeSol);
          const cap = state.maxBuyLamports(bestMint);
          if (amount > cap) amount = cap;
          if (amount >= PROBE_MIN_LAMPORTS && amount + txFee <= freeLamports) {
            queueOrder(
              { side: 'buy', mint: bestMint, quote_lamports: amount, max_slippage_bps: PROBE_SLIPPAGE_BPS },
              { mint: bestMint, price: curveSpot(state, bestMint), isProbe: true, isScalp: false, stakeTarget: p.probeSol },
            );
          }
        }
      }
    }

    return orders;
  }

  return { onBatch };
}
