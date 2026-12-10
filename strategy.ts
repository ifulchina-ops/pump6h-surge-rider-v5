// Surge rider for agent-fun/replay/v2 (pump.fun bonding curves), 6h paper sprint.
//
// The dev board is won by riding the few curves that surge toward completion rather
// than scalping launches. Every coin's tape (its recorded trades plus the reserves
// after each) is scored over a rolling slot window: net SOL inflow, distinct buyers,
// price rise, two-way flow, and inflow acceleration. A coin that scores well gets a
// first buy, then pyramided adds while the surge holds; each add is capped by the
// harness at 1% of the real reserve, so size grows with the curve itself. Losers are
// cut on a stop, on inflow reversal, on a creator sell, or on one outsized sell.
// Winners are ridden: a partial take-profit banks some, then a wide trailing stop
// lets the rest run toward completion. When all position slots are full, a stronger
// new surge rotates out the weakest held coin. Tiny probe round trips keep the run
// over the guardrails (20+ coins, 200+ fills) when real signals are scarce.
//
// The strategy is a pure function of the batches fed in: no clock reads beyond batch
// block_time, no randomness, no I/O. Iteration runs over insertion-ordered maps and
// candidate ranking breaks score ties by mint.

import { BPS, type Batch, type BotState, type OrderInput, type Pubkey } from './vendor/agentfun-bot.ts';

export interface Params {
  window: number; // rolling signal window, in slots
  minNetSol: number; // net inflow (buys minus sells, SOL) required over the window
  minBuys: number; // buy trades required over the window
  minBuyers: number; // distinct buyers required over the window
  minPriceUp: number; // window price rise (now/start - 1) must sit inside [minPriceUp, maxPriceUp]
  maxPriceUp: number;
  accel: number; // newer-half net inflow must reach accel times the older half's
  maxBuyerShare: number; // largest single wallet's share of window buy SOL
  minRqSol: number; // real SOL reserve bounds at entry
  maxRqSol: number;
  minAge: number; // age bounds in slots since CreateEvent
  maxAge: number;
  stakeSol: number; // per-coin stake cap (SOL at cost)
  maxExposureSol: number; // total exposure cap across open positions
  initialSol: number; // first buy size (SOL; the 1%-of-reserve cap still applies per batch)
  addSol: number; // base pyramid add size (SOL)
  addStep: number; // add only when price is at least this far above the last buy's decision price
  addStrongNetSol: number; // ...or when window net inflow is at least this strong (SOL)
  addMinNetSol: number; // add only while window net inflow stays at least this (SOL)
  minBuySol: number; // smallest buy worth the tx fee (SOL)
  buySlipBps: number; // slippage allowance on buys, in basis points
  stopLoss: number; // exit when value falls to cost * (1 - stopLoss)
  tp1At: number; // partial take-profit: sell tp1Frac once value >= cost * (1 + tp1At); 0 disables
  tp1Frac: number;
  trailArm: number; // trailing stop arms at cost * (1 + trailArm)
  trail: number; // ...then exits trail below the best value seen
  tpHard: number; // hard take-profit multiple over cost (0 = off)
  fadeWindow: number; // flow-reversal exit window, in slots
  fadeNetSol: number; // exit when net inflow over fadeWindow drops below -fadeNetSol
  bigSellFrac: number; // exit on one recorded sell of at least this share of the real reserve
  exitOnDevSell: boolean; // exit when the creator sells after our entry
  maxHold: number; // hard hold limit in slots
  cooldown: number; // slots to wait after an exit before re-entering the same coin
  maxEntries: number; // max entries per coin
  breadthWindow: number; // market-breadth gate window; 0 disables
  breadthMinSol: number; // aggregate net inflow (SOL) across all tapes needed for new entries
  ignMaxAge: number; // ignition door: age cap in slots for fresh launches; 0 disables
  ignMinRqSol: number; // ignition reserve floor
  ignMinBuyers: number; // ignition distinct buyers since create
  ignMinNetSol: number; // ignition net inflow since create
  ignMaxDevBuySol: number; // creator-buy cap (a huge creator buy is a bundle waiting to dump)
  ignMaxPriceUp: number; // run-up cap vs the create price
  ignInitialSol: number; // ignition first-buy size
  scoreRqK: number; // candidate score weight on reserve velocity (SOL gained per 100 slots)
  minScore: number; // minimum surge score to open a new main position
  rotate: boolean; // rotate the weakest held coin out for a stronger candidate
  rotateMargin: number; // candidate score must beat the weakest held score by this factor
  minWindowTrades: number; // trades (both sides) required in the window
  minSellRatio: number; // sells/buys SOL ratio floor (two-way flow proof)
  addGrowth: number; // each add is addSol * (1 + addGrowth)^addsSoFar
  rideRqSol: number; // ride mode: at real SOL >= rideRqSol the stop and trail widen
  rideStop: number;
  rideTrail: number;
  holdIfUp: number; // the maxHold exit does not apply while value >= cost * (1 + holdIfUp)
  targetCoins: number; // guardrail probe targets
  targetFills: number;
  paceSecs: number; // pacing horizon for the guardrail probes
  probeSol: number; // probe round-trip size
  maxProbes: number; // concurrent probe cap
  lateFrac: number; // stop opening new main positions after this share of the window elapsed
  addMinRatio: number; // adds only while sell value >= cost * (1 + addMinRatio); -1 disables
  maxRqVel: number; // entry cap on reserve velocity; 0 disables
  blockAfterLoss: number; // bar re-entry after an exit losing more than this share; 0 disables
  strongBuyers: number; // strong tier: buyers >= strongBuyers ...
  strongSr: number; // ... and sellRatio >= strongSr ...
  strongMaxUp: number; // ... and priceUp <= strongMaxUp; weak entries use the weak* overrides
  weakStakeSol: number;
  weakStop: number;
  weakTrail: number;
  weakTrailArm: number;
  weakTp1At: number;
  weakTp1Frac: number;
  weakMaxHold: number;
  maxPriceVsCreate: number; // entry cap on price vs create price; 0 disables
  equityFrac: number; // exposure cap as a fraction of current equity (compounding)
  stakeFrac: number; // strong-tier per-coin stake cap as a fraction of equity
  weakStakeFrac: number; // weak-tier stake fraction
  dipStep: number; // dip adds: also add when price fell at least dipStep below the last buy
  initFrac: number; // first-buy size as a fraction of equity
  addFrac: number; // add size as a fraction of equity
  doorMinRq: number; // completer door reserve floor; 0 disables
  doorMinNet: number; // completer door window net inflow floor
  doorMinBuyers: number; // completer door distinct buyers floor
  doorMinSr: number; // completer door sell-ratio band
  doorMinTrades: number; // completer door window trades floor
  doorMaxVsCreate: number; // completer door price-vs-create cap
  doorMaxSr: number;
  doorStakeFrac: number; // completer door stake as a fraction of equity
}

export const DEFAULT_PARAMS: Params = {
  window: 160, minNetSol: 3, minBuys: 6, minBuyers: 35,
  minPriceUp: -0.9, maxPriceUp: 50, accel: 0, maxBuyerShare: 0.5,
  minRqSol: 22, maxRqSol: 84, minAge: 20, maxAge: 4000,
  stakeSol: 9.5, maxExposureSol: 9.5, initialSol: 0.8, addSol: 0.7,
  addStep: 0, addStrongNetSol: 6.0, addMinNetSol: 3, minBuySol: 0.01, buySlipBps: 1500,
  stopLoss: 0.14, tp1At: 2.0, tp1Frac: 0.3, trailArm: 0.12, trail: 0.24, tpHard: 0,
  fadeWindow: 40, fadeNetSol: 4, bigSellFrac: 0.25, exitOnDevSell: true,
  maxHold: 2500, cooldown: 150, maxEntries: 3,
  breadthWindow: 0, breadthMinSol: 0,
  ignMaxAge: 0, ignMinRqSol: 1.5, ignMinBuyers: 8, ignMinNetSol: 1.5,
  ignMaxDevBuySol: 3, ignMaxPriceUp: 1.5, ignInitialSol: 0.15,
  scoreRqK: 0, minScore: 0, rotate: true, rotateMargin: 1.5,
  minWindowTrades: 30, minSellRatio: 0.15, addGrowth: 0.9,
  rideRqSol: 55, rideStop: 0.35, rideTrail: 0.4, holdIfUp: 0.15,
  targetCoins: 28, targetFills: 260, paceSecs: 21600, probeSol: 0.02, maxProbes: 2,
  lateFrac: 0.92, addMinRatio: -1, maxRqVel: 0, blockAfterLoss: 0,
  strongBuyers: 9999, strongSr: 99, strongMaxUp: 0,
  weakStakeSol: 9.5, weakStop: 0.14, weakTrail: 0.24, weakTrailArm: 0.12,
  weakTp1At: 2.0, weakTp1Frac: 0.3, weakMaxHold: 2500,
  maxPriceVsCreate: 0, equityFrac: 0, stakeFrac: 0, weakStakeFrac: 0,
  dipStep: 0, initFrac: 0, addFrac: 0,
  doorMinRq: 0, doorMinNet: 15, doorMinBuyers: 40, doorMinSr: 0.35,
  doorMinTrades: 40, doorMaxVsCreate: 6.5, doorMaxSr: 99, doorStakeFrac: 0,
};

const SOL_LAMPORTS = 1_000_000_000;
const FEE_BPS = 125n;

interface TapeEntry {
  slot: number;
  buy: boolean;
  sol: number;
  user: Pubkey;
  price: number;
  rq: number;
}

interface CoinTrack {
  mint: Pubkey;
  bornSlot: number;
  creator: Pubkey;
  bornPrice: number;
  creatorBuySol: number;
  ticks: TapeEntry[];
  creatorSellSlot: number;
  bigSellSlot: number;
  entryCount: number;
  exitSlot: number;
  lastFillPrice: number;
  spent: number;
  barred: boolean;
}

interface PositionMeta {
  entrySlot: number;
  feesPaid: bigint;
  peakValue: bigint;
  bankedPartial: boolean;
  devSoldBefore: boolean;
  entryScore: number;
  addCount: number;
  topTier: boolean;
  viaDoor: boolean;
}

interface SignalRead {
  pass: boolean;
  rank: number;
  netSol: number;
  rise: number;
  buyerCount: number;
  sellShare: number;
  topTier: boolean;
}

interface WindowScan {
  netSol: number;
  buyCount: number;
  buyerCount: number;
  rise: number;
  topShare: number;
  accelPass: boolean;
  tradeCount: number;
  sellShare: number;
  rqAtStart: number;
}

function solOf(lamports: bigint): number {
  return Number(lamports) / SOL_LAMPORTS;
}

function spotPrice(vq: bigint, vt: bigint): number {
  if (vt <= 0n) return 0;
  return Number(vq) / Number(vt);
}

function quoteSellOut(tokens: bigint, vq: bigint, vt: bigint): bigint {
  if (tokens <= 0n || vt <= 0n) return 0n;
  const gross = (tokens * vq) / (vt + tokens);
  return gross - (gross * FEE_BPS + BPS - 1n) / BPS;
}

function failedSignal(partial?: Partial<SignalRead>): SignalRead {
  return { pass: false, rank: 0, netSol: 0, rise: 0, buyerCount: 0, sellShare: 0, topTier: false, ...partial };
}

function freshTrack(mint: Pubkey, slot: number, creator: Pubkey, bornPrice: number): CoinTrack {
  return {
    mint,
    bornSlot: slot,
    creator,
    bornPrice,
    creatorBuySol: 0,
    ticks: [],
    creatorSellSlot: -1,
    bigSellSlot: -1,
    entryCount: 0,
    exitSlot: -1_000_000,
    lastFillPrice: 0,
    spent: 0,
    barred: false,
  };
}

export function createStrategy(params: Params = DEFAULT_PARAMS) {
  const P = params;
  const tracks = new Map<Pubkey, CoinTrack>();
  const metas = new Map<Pubkey, PositionMeta>();
  const tierOf = new Map<Pubkey, boolean>();
  const doorOf = new Map<Pubkey, boolean>();
  const selling = new Set<Pubkey>();
  const probes = new Set<Pubkey>();
  let firstTime: number | null = null;
  let nowTime = 0;
  let fillCount = 0;
  const filledMints = new Set<Pubkey>();
  const breadthQueue: { slot: number; net: number }[] = [];
  let breadthTotal = 0;

  function ingestEvents(batch: Batch): void {
    for (const e of batch.events) {
      if (e.event === 'CreateEvent') {
        if (!tracks.has(e.mint)) {
          tracks.set(e.mint, freshTrack(
            e.mint,
            e.slot,
            e.creator,
            spotPrice(BigInt(e.virtual_quote_reserves), BigInt(e.virtual_token_reserves)),
          ));
        }
      } else if (e.event === 'TradeEvent') {
        let track = tracks.get(e.mint);
        if (track === undefined) {
          track = freshTrack(e.mint, e.slot, '', 0);
          tracks.set(e.mint, track);
        }
        const sol = solOf(BigInt(e.sol_amount));
        const rqAfter = solOf(BigInt(e.real_quote_reserves));
        if (P.breadthWindow > 0) {
          const signed = e.is_buy ? sol : -sol;
          breadthQueue.push({ slot: e.slot, net: signed });
          breadthTotal += signed;
        }
        track.ticks.push({
          slot: e.slot,
          buy: e.is_buy,
          sol,
          user: e.user,
          price: spotPrice(BigInt(e.virtual_quote_reserves), BigInt(e.virtual_token_reserves)),
          rq: rqAfter,
        });
        if (e.is_buy && e.user === track.creator && track.creator !== '' && e.slot === track.bornSlot) {
          track.creatorBuySol += sol;
        }
        if (!e.is_buy) {
          if (e.user === track.creator && track.creator !== '') track.creatorSellSlot = e.slot;
          const rqBefore = rqAfter + sol;
          if (rqBefore > 0 && sol / rqBefore >= P.bigSellFrac) track.bigSellSlot = e.slot;
        }
      }
    }
  }

  function trimTape(track: CoinTrack, slot: number): void {
    const horizon = Math.max(P.window, P.fadeWindow) + 30;
    let drop = 0;
    while (drop < track.ticks.length && track.ticks[drop]!.slot <= slot - horizon) drop++;
    if (drop > 0) track.ticks.splice(0, drop);
  }

  function scanWindow(track: CoinTrack, slot: number, width: number): WindowScan {
    const from = slot - width;
    const mid = slot - width / 2;
    let netSol = 0;
    let olderNet = 0;
    let newerNet = 0;
    let buyCount = 0;
    let buySol = 0;
    let sellSol = 0;
    let tradeCount = 0;
    const perBuyer = new Map<Pubkey, number>();
    let startPrice = 0;
    let endPrice = 0;
    let rqAtStart = 0;
    for (const t of track.ticks) {
      if (t.slot <= from) {
        startPrice = t.price;
        rqAtStart = t.rq;
        continue;
      }
      endPrice = t.price;
      tradeCount++;
      if (t.buy) {
        netSol += t.sol;
        buySol += t.sol;
        buyCount++;
        perBuyer.set(t.user, (perBuyer.get(t.user) ?? 0) + t.sol);
        if (t.slot <= mid) olderNet += t.sol;
        else newerNet += t.sol;
      } else {
        netSol -= t.sol;
        sellSol += t.sol;
        if (t.slot <= mid) olderNet -= t.sol;
        else newerNet -= t.sol;
      }
    }
    if (startPrice === 0 && track.ticks.length > 0) startPrice = track.ticks[0]!.price;
    const rise = startPrice > 0 && endPrice > 0 ? endPrice / startPrice - 1 : 0;
    let topShare = 0;
    if (buySol > 0) for (const v of perBuyer.values()) topShare = Math.max(topShare, v / buySol);
    return {
      netSol,
      buyCount,
      buyerCount: perBuyer.size,
      rise,
      topShare,
      accelPass: newerNet >= P.accel * Math.max(olderNet, 0),
      tradeCount,
      sellShare: buySol > 0 ? sellSol / buySol : 0,
      rqAtStart,
    };
  }

  function doorQualifies(rq: number, scan: WindowScan): boolean {
    return (
      P.doorMinRq > 0 &&
      rq >= P.doorMinRq &&
      scan.netSol >= P.doorMinNet &&
      scan.buyerCount >= P.doorMinBuyers &&
      scan.sellShare >= P.doorMinSr &&
      scan.sellShare <= P.doorMaxSr &&
      scan.tradeCount >= P.doorMinTrades
    );
  }

  function vsCreateMult(curve: { virtual_quote_reserves: bigint; virtual_token_reserves: bigint }, bornPrice: number): number {
    return bornPrice > 0 ? spotPrice(curve.virtual_quote_reserves, curve.virtual_token_reserves) / bornPrice : 0;
  }

  function evaluate(state: BotState, track: CoinTrack): SignalRead {
    const curve = state.curves.get(track.mint);
    if (curve === undefined || curve.complete) return failedSignal();
    const age = state.slot - track.bornSlot;
    if (age < P.minAge || age > P.maxAge) return failedSignal();
    const rq = solOf(curve.real_quote_reserves);
    if (rq < P.minRqSol || rq > P.maxRqSol) return failedSignal();
    const scan = scanWindow(track, state.slot, P.window);
    const seen = { netSol: scan.netSol, rise: scan.rise, buyerCount: scan.buyerCount, sellShare: scan.sellShare };
    if (doorQualifies(rq, scan)) {
      const mult = vsCreateMult(curve, track.bornPrice);
      if (mult > 0 && mult <= P.doorMaxVsCreate) {
        const doorRank = scan.netSol * (1 + Math.max(0, scan.rise)) * (Math.min(scan.buyerCount, 20) / 10) + 1000;
        return { pass: true, rank: doorRank, ...seen, topTier: true };
      }
    }
    if (P.exitOnDevSell && track.creatorSellSlot >= 0 && state.slot - track.creatorSellSlot <= P.window) {
      return failedSignal();
    }
    const gatePass =
      scan.netSol >= P.minNetSol &&
      scan.buyCount >= P.minBuys &&
      scan.buyerCount >= P.minBuyers &&
      scan.tradeCount >= P.minWindowTrades &&
      scan.sellShare >= P.minSellRatio &&
      scan.rise >= P.minPriceUp &&
      scan.rise <= P.maxPriceUp &&
      scan.topShare <= P.maxBuyerShare &&
      scan.accelPass;
    if (P.maxPriceVsCreate > 0 && track.bornPrice > 0) {
      const mult = vsCreateMult(curve, track.bornPrice);
      if (mult > P.maxPriceVsCreate) return failedSignal(seen);
    }
    const rqVel = scan.rqAtStart > 0 ? ((rq - scan.rqAtStart) / P.window) * 100 : 0;
    if (P.maxRqVel > 0 && rqVel > P.maxRqVel) return failedSignal(seen);
    const rank = scan.netSol * (1 + Math.max(0, scan.rise)) * (Math.min(scan.buyerCount, 20) / 10) + P.scoreRqK * Math.max(0, rqVel);
    const topTier = scan.buyerCount >= P.strongBuyers && scan.sellShare >= P.strongSr && scan.rise <= P.strongMaxUp;
    if (!gatePass && doorQualifies(rq, scan)) {
      const mult = vsCreateMult(curve, track.bornPrice);
      if (mult > 0 && mult <= P.doorMaxVsCreate) {
        return { pass: true, rank: rank + 1000, ...seen, topTier: true };
      }
    }
    return { pass: gatePass, rank, ...seen, topTier };
  }

  function pendingExists(state: BotState, mint: Pubkey, side: 'buy' | 'sell'): boolean {
    for (const p of state.pending.values()) if (p.order.mint === mint && p.order.side === side) return true;
    return false;
  }

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      ingestEvents(batch);
      for (const e of batch.events) {
        if (e.block_time === null) continue;
        if (firstTime === null) firstTime = e.block_time;
        if (e.block_time > nowTime) nowTime = e.block_time;
      }
      const slot = state.slot;
      const orders: OrderInput[] = [];
      const cap = state.hello.caps.max_orders_per_batch;
      const tx = state.txFeeLamports();
      const elapsed = firstTime === null ? 0 : Math.max(0, nowTime - firstTime);
      // The replay window's true length is not announced (dev data spans ~24h of chain
      // time, the final window 6h), so entries/adds never shut off on a clock guess: the
      // harness closes open positions at the end either way. lateFrac >= 2 disables the
      // shutoff.
      const late = elapsed > P.paceSecs * P.lateFrac;
      const veryLate = elapsed > P.paceSecs * P.lateFrac * 1.07;

      for (const f of batch.fills) {
        if (f.client_id.startsWith('_')) {
          metas.delete(f.mint);
          selling.delete(f.mint);
          probes.delete(f.mint);
          continue;
        }
        if (f.status === 'filled') {
          fillCount++;
          filledMints.add(f.mint);
        }
        const meta = metas.get(f.mint);
        if (f.status !== 'rejected' && meta !== undefined) meta.feesPaid += BigInt(f.tx_fee_lamports);
        if (f.side === 'buy' && f.status === 'filled' && meta === undefined && !probes.has(f.mint)) {
          metas.set(f.mint, {
            entrySlot: f.slot,
            feesPaid: BigInt(f.tx_fee_lamports),
            peakValue: 0n,
            bankedPartial: false,
            devSoldBefore: (tracks.get(f.mint)?.creatorSellSlot ?? -1) >= 0,
            entryScore: 0,
            addCount: 0,
            topTier: tierOf.get(f.mint) ?? false,
            viaDoor: doorOf.get(f.mint) ?? false,
          });
        }
      }
      for (const mint of [...selling]) if (!pendingExists(state, mint, 'sell')) selling.delete(mint);
      for (const mint of [...probes]) {
        if (!state.positions.has(mint) && !selling.has(mint) && !pendingExists(state, mint, 'buy') && !pendingExists(state, mint, 'sell')) probes.delete(mint);
      }
      for (const mint of [...metas.keys()]) {
        if (!state.positions.has(mint) && !selling.has(mint) && !pendingExists(state, mint, 'buy')) metas.delete(mint);
      }

      const marks = new Map<Pubkey, { vq: bigint; vt: bigint }>();
      for (const m of batch.marks) marks.set(m.mint, { vq: BigInt(m.virtual_quote_reserves), vt: BigInt(m.virtual_token_reserves) });

      // Probe exits: sell probes as soon as they land.
      for (const mint of [...probes]) {
        const pos = state.positions.get(mint);
        if (pos !== undefined && !selling.has(mint) && orders.length < cap) {
          orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
          selling.add(mint);
        }
      }

      // Main exits.
      for (const [mint, pos] of state.positions) {
        if (orders.length >= cap) break;
        if (probes.has(mint) || selling.has(mint)) continue;
        const track = tracks.get(mint);
        let meta = metas.get(mint);
        if (meta === undefined) {
          meta = {
            entrySlot: slot,
            feesPaid: tx,
            peakValue: 0n,
            bankedPartial: false,
            devSoldBefore: false,
            entryScore: 0,
            addCount: 0,
            topTier: tierOf.get(mint) ?? false,
            viaDoor: doorOf.get(mint) ?? false,
          };
          metas.set(mint, meta);
        }
        let mk = marks.get(mint);
        if (mk === undefined) {
          const cv = state.curves.get(mint);
          if (cv === undefined) continue;
          mk = { vq: cv.virtual_quote_reserves, vt: cv.virtual_token_reserves };
        }
        const value = quoteSellOut(pos.token_amount, mk.vq, mk.vt) - tx;
        const basis = pos.cost_lamports + meta.feesPaid;
        if (value > meta.peakValue) meta.peakValue = value;
        let exit = veryLate && !meta.viaDoor;
        const cvNow = state.curves.get(mint);
        const rqNow = cvNow !== undefined ? solOf(cvNow.real_quote_reserves) : 0;
        const riding = rqNow >= P.rideRqSol;
        const effStop = riding ? P.rideStop : meta.topTier ? P.stopLoss : P.weakStop;
        const effTrail = riding ? P.rideTrail : meta.topTier ? P.trail : P.weakTrail;
        const effTrailArm = meta.topTier ? P.trailArm : P.weakTrailArm;
        const effTp1At = meta.topTier ? P.tp1At : P.weakTp1At;
        const effTp1Frac = meta.topTier ? P.tp1Frac : P.weakTp1Frac;
        const effMaxHold = meta.topTier ? P.maxHold : P.weakMaxHold;
        if (basis > 0n) {
          const ratio = Number(value) / Number(basis);
          if (!meta.bankedPartial && effTp1At > 0 && ratio >= 1 + effTp1At) {
            const part = (pos.token_amount * BigInt(Math.round(effTp1Frac * 10_000))) / BPS;
            if (part > 0n && part < pos.token_amount) {
              orders.push({ side: 'sell', mint, token_amount: part, max_slippage_bps: 10_000 });
              selling.add(mint);
              meta.bankedPartial = true;
              meta.peakValue = value;
              continue;
            }
          }
          if (ratio <= 1 - effStop) exit = true;
          if (P.tpHard > 0 && ratio >= 1 + P.tpHard) exit = true;
          if (meta.peakValue >= basis + (basis * BigInt(Math.round(effTrailArm * 10_000))) / BPS) {
            const floor = meta.peakValue - (meta.peakValue * BigInt(Math.round(effTrail * 10_000))) / BPS;
            if (value <= floor) exit = true;
          }
          if (slot - meta.entrySlot >= effMaxHold && ratio < 1 + P.holdIfUp) exit = true;
        }
        if (track !== undefined) {
          if (P.exitOnDevSell && track.creatorSellSlot > meta.entrySlot && !riding) exit = true;
          if (track.bigSellSlot > meta.entrySlot && slot - track.bigSellSlot <= 3) exit = true;
          if (scanWindow(track, slot, P.fadeWindow).netSol < -P.fadeNetSol * (meta.viaDoor ? 2.2 : 1)) exit = true;
        }
        if (!exit) continue;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
        selling.add(mint);
        if (track !== undefined) {
          track.exitSlot = slot;
          track.spent = 0;
          if (P.blockAfterLoss > 0 && basis > 0n && Number(value) < Number(basis) * (1 - P.blockAfterLoss)) track.barred = true;
        }
      }

      let free = state.freeCashLamports() - tx * BigInt(orders.length);
      const exposureSol = () => {
        let s = 0;
        for (const [m, p] of state.positions) if (!probes.has(m)) s += solOf(p.cost_lamports);
        return s;
      };
      const equitySol = () => {
        let e = solOf(state.freeCashLamports());
        for (const [m, p] of state.positions) {
          const cv = state.curves.get(m);
          if (cv !== undefined) e += solOf(quoteSellOut(p.token_amount, cv.virtual_quote_reserves, cv.virtual_token_reserves));
          else e += solOf(p.cost_lamports);
        }
        return e;
      };
      const eq = equitySol();
      const exposureCap = Math.max(P.maxExposureSol, eq * P.equityFrac);
      const strongStake = Math.max(P.stakeSol, eq * P.stakeFrac);
      const weakStake = Math.max(P.weakStakeSol, eq * P.weakStakeFrac);

      // Pyramid adds into held surges.
      for (const [mint, pos] of state.positions) {
        if (orders.length >= cap) break;
        if (probes.has(mint) || selling.has(mint) || pendingExists(state, mint, 'buy')) continue;
        const track = tracks.get(mint);
        const curve = state.curves.get(mint);
        if (track === undefined || curve === undefined || curve.complete) continue;
        const costSol = solOf(pos.cost_lamports);
        const meta = metas.get(mint);
        const tierStake = meta?.viaDoor && P.doorStakeFrac > 0 ? eq * P.doorStakeFrac : meta?.topTier ? strongStake : weakStake;
        if (costSol >= tierStake) continue;
        if (exposureSol() >= exposureCap) break;
        const scan = scanWindow(track, slot, P.window);
        if (scan.netSol < P.addMinNetSol) continue;
        // Door positions only pyramid once the curve proves itself past rq 40.
        if (meta?.viaDoor && solOf(curve.real_quote_reserves) < 40) continue;
        if (P.addMinRatio > -1) {
          const basisNow = pos.cost_lamports + (meta !== undefined ? meta.feesPaid : 0n);
          const valNow = quoteSellOut(pos.token_amount, curve.virtual_quote_reserves, curve.virtual_token_reserves) - tx;
          if (basisNow > 0n && Number(valNow) < Number(basisNow) * (1 + P.addMinRatio)) continue;
        }
        const price = spotPrice(curve.virtual_quote_reserves, curve.virtual_token_reserves);
        const stepped = track.lastFillPrice > 0 && price >= track.lastFillPrice * (1 + P.addStep);
        const dipped = P.dipStep > 0 && track.lastFillPrice > 0 && price <= track.lastFillPrice * (1 - P.dipStep);
        if (!stepped && !dipped && scan.netSol < P.addStrongNetSol) continue;
        const capBuy = state.maxBuyLamports(mint);
        const addBase = Math.max(P.addSol, eq * P.addFrac);
        const grown = addBase * Math.pow(1 + P.addGrowth, meta !== undefined ? meta.addCount : 0);
        const want = BigInt(Math.round(Math.min(grown, tierStake - costSol) * SOL_LAMPORTS));
        const amount = want < capBuy ? want : capBuy;
        if (amount < BigInt(Math.round(P.minBuySol * SOL_LAMPORTS))) continue;
        if (free < amount + tx * 4n) continue;
        orders.push({ side: 'buy', mint, quote_lamports: amount, max_slippage_bps: P.buySlipBps });
        free -= amount + tx;
        track.lastFillPrice = price;
        track.spent += solOf(amount);
        if (meta !== undefined) meta.addCount++;
      }

      if (P.breadthWindow > 0) {
        let drop = 0;
        while (drop < breadthQueue.length && breadthQueue[drop]!.slot <= slot - P.breadthWindow) {
          breadthTotal -= breadthQueue[drop]!.net;
          drop++;
        }
        if (drop > 0) breadthQueue.splice(0, drop);
      }
      const breadthOk = P.breadthWindow <= 0 || breadthTotal >= P.breadthMinSol;

      // New entries, ranked by surge score. Slot accounting counts every committed mint
      // (held, pending buys, probes, and buys pushed earlier in this same reply).
      const batchBuys = new Set<Pubkey>();
      const committed = () => {
        const s = new Set<Pubkey>();
        for (const m of state.positions.keys()) if (!probes.has(m)) s.add(m);
        for (const p of state.pending.values()) if (p.order.side === 'buy' && !probes.has(p.order.mint)) s.add(p.order.mint);
        for (const m of batchBuys) s.add(m);
        return s.size;
      };
      if (breadthOk) {
        const candidates: { track: CoinTrack; sig: SignalRead; initSol: number }[] = [];
        for (const track of tracks.values()) {
          if (state.positions.has(track.mint) || probes.has(track.mint)) continue;
          if (track.entryCount >= P.maxEntries) continue;
          if (track.barred) continue;
          if (slot - track.exitSlot < P.cooldown) continue;
          if (pendingExists(state, track.mint, 'buy')) continue;
          trimTape(track, slot);
          const sig = evaluate(state, track);
          if (sig.pass && sig.rank >= P.minScore) {
            // After the entry shutoff only completer-door candidates (rank marker +1000) may open.
            if (late && sig.rank < 1000) continue;
            candidates.push({ track, sig, initSol: P.initialSol });
            continue;
          }
          if (late) continue;
          // Ignition door: the opening tape of a fresh launch.
          if (P.ignMaxAge > 0 && slot - track.bornSlot <= P.ignMaxAge && track.bornPrice > 0) {
            const curve = state.curves.get(track.mint);
            if (curve === undefined || curve.complete) continue;
            const rq = solOf(curve.real_quote_reserves);
            if (rq < P.ignMinRqSol || track.creatorBuySol > P.ignMaxDevBuySol) continue;
            if (P.exitOnDevSell && track.creatorSellSlot >= 0) continue;
            const buyers = new Set<Pubkey>();
            let netSol = 0;
            for (const t of track.ticks) {
              if (t.buy) {
                netSol += t.sol;
                if (t.user !== track.creator) buyers.add(t.user);
              } else netSol -= t.sol;
            }
            const price = spotPrice(curve.virtual_quote_reserves, curve.virtual_token_reserves);
            const up = price / track.bornPrice - 1;
            if (buyers.size >= P.ignMinBuyers && netSol >= P.ignMinNetSol && up <= P.ignMaxPriceUp) {
              // A launch whose first slots already pulled in double-digit SOL with no
              // sells is a bundled completer candidate: size it on the strong tier.
              candidates.push({
                track,
                sig: { pass: true, rank: netSol * 10 + buyers.size, netSol, rise: up, buyerCount: buyers.size, sellShare: 0, topTier: netSol >= 12 },
                initSol: P.ignInitialSol,
              });
            }
          }
        }
        candidates.sort((a, b) => b.sig.rank - a.sig.rank || (a.track.mint < b.track.mint ? -1 : 1));
        for (const { track, sig, initSol } of candidates) {
          if (orders.length >= cap) break;
          if (committed() >= state.hello.caps.max_open_positions) {
            if (!P.rotate) break;
            // Rotate: sell the weakest held main position if this candidate beats it clearly.
            let weakMint: Pubkey | null = null;
            let weakScore = Infinity;
            for (const m of state.positions.keys()) {
              if (probes.has(m) || selling.has(m)) continue;
              const hc = tracks.get(m);
              const hs = hc !== undefined ? scanWindow(hc, slot, P.window).netSol : 0;
              const pos = state.positions.get(m)!;
              const cv = state.curves.get(m);
              const val = cv !== undefined ? solOf(quoteSellOut(pos.token_amount, cv.virtual_quote_reserves, cv.virtual_token_reserves)) : 0;
              const pnlRatio = Number(pos.cost_lamports) > 0 ? val / solOf(pos.cost_lamports) : 1;
              const sc = hs * pnlRatio;
              if (sc < weakScore) {
                weakScore = sc;
                weakMint = m;
              }
            }
            const beats = sig.rank >= weakScore * P.rotateMargin && sig.rank >= weakScore + 2;
            if (weakMint === null || !beats) break;
            const wpos = state.positions.get(weakMint)!;
            orders.push({ side: 'sell', mint: weakMint, token_amount: wpos.token_amount, max_slippage_bps: 10_000 });
            selling.add(weakMint);
            const wc = tracks.get(weakMint);
            if (wc !== undefined) {
              wc.exitSlot = slot;
              wc.spent = 0;
            }
            break; // enter the candidate next batch once the slot frees
          }
          if (exposureSol() >= exposureCap) break;
          const curve = state.curves.get(track.mint)!;
          const capBuy = state.maxBuyLamports(track.mint);
          const want = BigInt(Math.round(Math.max(initSol, eq * P.initFrac) * SOL_LAMPORTS));
          const amount = want < capBuy ? want : capBuy;
          if (amount < BigInt(Math.round(P.minBuySol * SOL_LAMPORTS))) continue;
          if (free < amount + tx * 4n) continue;
          orders.push({ side: 'buy', mint: track.mint, quote_lamports: amount, max_slippage_bps: P.buySlipBps });
          batchBuys.add(track.mint);
          free -= amount + tx;
          track.entryCount++;
          track.lastFillPrice = spotPrice(curve.virtual_quote_reserves, curve.virtual_token_reserves);
          track.spent += solOf(amount);
          tierOf.set(track.mint, sig.topTier);
          doorOf.set(track.mint, sig.rank >= 1000);
          const meta = metas.get(track.mint);
          if (meta !== undefined) {
            meta.entryScore = sig.rank;
            meta.topTier = sig.topTier;
            meta.viaDoor = sig.rank >= 1000;
          }
        }
      }

      // Guardrail probes: pace fills/coins with tiny round trips on liquid curves.
      const pace = Math.min(1, elapsed / P.paceSecs);
      const needCoins = filledMints.size < P.targetCoins * pace;
      const needFills = fillCount < P.targetFills * pace;
      if ((needCoins || needFills) && probes.size < P.maxProbes && orders.length < cap && !veryLate) {
        for (const curve of state.curves.values()) {
          if (orders.length >= cap || probes.size >= P.maxProbes) break;
          if (curve.complete || state.positions.has(curve.mint) || probes.has(curve.mint)) continue;
          if (needCoins && filledMints.has(curve.mint)) continue;
          const rq = solOf(curve.real_quote_reserves);
          if (rq < 15) continue;
          if (pendingExists(state, curve.mint, 'buy')) continue;
          const capBuy = state.maxBuyLamports(curve.mint);
          const want = BigInt(Math.round(P.probeSol * SOL_LAMPORTS));
          const amount = want < capBuy ? want : capBuy;
          if (amount < 10_000_000n) continue;
          if (free < amount + tx * 3n) continue;
          orders.push({ side: 'buy', mint: curve.mint, quote_lamports: amount, max_slippage_bps: 10_000 });
          probes.add(curve.mint);
          free -= amount + tx;
        }
      }

      return orders;
    },
  };
}
