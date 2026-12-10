// Surge Rider v5 — entrypoint for the Pump.fun 6h paper sprint (agent-fun/replay/v2).
// The trading logic lives in strategy.ts; this file only pins the tuned parameter set
// for this edition's dev window and hands it to the vendored bot runner (the SDK shim
// in vendor/agentfun-bot.ts, kept byte for byte). The grader runs `node /bot/main.ts`.

import { runBot } from './vendor/agentfun-bot.ts';
import { createStrategy, DEFAULT_PARAMS, type Params } from './strategy.ts';

// Tuned overrides layered over DEFAULT_PARAMS, grouped by role so each block can be
// retuned without disturbing the others.
const TUNED: Params = {
  ...DEFAULT_PARAMS,

  // Rolling tape window plus the main entry gate.
  window: 110,
  minNetSol: 2,
  minBuyers: 20,
  minSellRatio: 0.3624,
  minWindowTrades: 13,
  minPriceUp: -0.9,
  maxPriceUp: 0.9901,
  maxPriceVsCreate: 7.7036,
  minAge: 13,
  maxAge: 6000,
  minRqSol: 5.2436,
  maxRqSol: 84,
  maxBuyerShare: 0.315,

  // Position sizing: flat stakes plus the equity-scaled compounding fractions.
  stakeSol: 9.5,
  weakStakeSol: 2.5,
  initialSol: 0.379,
  addSol: 0.5438,
  addGrowth: 2.2677,
  addStep: 0.032,
  addMinNetSol: 1.5831,
  addMinRatio: -0.3214,
  dipStep: 0.04,
  equityFrac: 0.3577,
  stakeFrac: 0.9836,
  weakStakeFrac: 0.4622,
  initFrac: 0.1124,
  addFrac: 0.1509,

  // Exits: stops, partial take-profit, trailing stops, flow-fade and dev-sell exits.
  stopLoss: 0.1467,
  weakStop: 0.1454,
  tp1At: 99,
  tp1Frac: 0.1051,
  weakTp1At: 0.3908,
  weakTp1Frac: 0.4897,
  trail: 0.2869,
  trailArm: 0.2753,
  weakTrail: 0.246,
  weakTrailArm: 0.0429,
  weakMaxHold: 1938,
  maxHold: 5402,
  holdIfUp: 0.05,
  fadeWindow: 40,
  fadeNetSol: 4,
  bigSellFrac: 0.2,
  exitOnDevSell: true,

  // Strong-tier split and the wide-stop ride mode for durable curves.
  strongBuyers: 42,
  strongSr: 0.42,
  strongMaxUp: 0.9264,
  rideRqSol: 45.9127,
  rideStop: 0.3802,
  rideTrail: 0.32,

  // Pacing, re-entry discipline, and the guardrail probe targets.
  cooldown: 34,
  maxEntries: 6,
  maxRqVel: 0,
  blockAfterLoss: 0.0422,
  targetCoins: 36,
  targetFills: 500,
  lateFrac: 0.4771,

  // Slot rotation: a stronger surge may evict the weakest held coin.
  rotate: true,
  rotateMargin: 1.1649,

  // Completer door: heavy two-way proof near completion qualifies on the strong tier.
  doorMinRq: 26.7193,
  doorMinNet: 11.3577,
  doorMinBuyers: 69,
  doorMinSr: 0.3403,
  doorMaxSr: 0.75,
  doorMinTrades: 114,
  doorMaxVsCreate: 5.2,
  doorStakeFrac: 0.5,
};

await runBot(createStrategy(TUNED));
