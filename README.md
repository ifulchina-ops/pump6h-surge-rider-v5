# Pump.fun 6h Paper Sprint — Surge Rider v5

[![make.fun](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81.svg)](https://make.fun/c/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81/ifulchina-ops/pump6h-surge-rider-v5/rank.svg)](https://make.fun/c/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81/ifulchina-ops/pump6h-surge-rider-v5/reward.svg)](https://make.fun/c/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81)

Bounty: https://make.fun/c/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81

A surge-riding paper-trading bot for the pump.fun bonding-curve replay. It scores each
coin's tape over a rolling window (net SOL inflow, distinct buyers, two-way flow, price
rise), opens on proven surges, pyramids adds while the surge holds (size capped by the
harness at 1% of the real reserve per batch), and rides winners with a wide trailing stop
toward curve completion. A completer door sizes up curves that already show heavy two-way
proof at high reserve, pyramiding only once the curve proves itself further. Losers are cut
on a stop, on inflow reversal, on a creator sell, or on one outsized sell. Position size
scales with current equity so wins compound. Tiny probe round trips keep the run over the
guardrails (20+ coins, drawdown under 50%).

Pure function of the batches fed in: no clock reads beyond batch block_time, no randomness,
no I/O.
