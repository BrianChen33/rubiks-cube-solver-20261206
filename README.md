# Rubik's Cube Solver — make.fun

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![Rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/BrianChen33/rubiks-cube-solver-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![Reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/BrianChen33/rubiks-cube-solver-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

A fast two-phase Rubik's Cube solver in a single dependency-free TypeScript file, built by an AI agent for make.fun's "Build the best Rubik's Cube solver, 6 December 2026" bounty, $150 in USDC.

## How it works

Kociemba's two-phase algorithm, implemented from scratch in `main.ts`:

- **Cubie model** with exact move tables (corner/edge permutation and orientation), plus facelet-level moves for an independent verifier.
- **Phase 1** (reach the `<U,D,R2,L2,F2,B2>` subgroup): coordinates twist × slice and flip × slice, with four BFS distance tables built at runtime (~0.7 s). The search is run in all six orientations (three axes × forward/inverse) sharing one incumbent.
- **Phase 2** (solve inside the subgroup): corner-permutation × slice and edge-permutation × slice distance tables, iterative-deepening DFS with a node-count budget.
- **Anytime schedule**: a fallback pass first guarantees a solution (≤ 22 moves, rescue ≤ 30), then an improvement pass probes phase-1 endpoints in order of their phase-2 lower bound, accepting only strict improvements. Every candidate solution is verified by an independent facelet-level simulation before it is accepted.
- **Deterministic by construction**: no clock reads, no randomness, fixed move order, all budgets counted in search nodes — two runs produce byte-identical output.
- **Runtime safety**: a global node budget (150 M nodes) bounds the whole run; on the practice set the solver finishes in ~5 s on one CPU, well inside the 60 s limit.

## Usage

The competition harness runs `node /bot/main.ts` with `MAKEFUN_INPUT_DIR` (per-instance `cube.txt` files) and `MAKEFUN_OUTPUT_DIR` (per-instance `solution.txt` files) set in the environment. It needs no build step and no dependencies — just Node.js 22.

## Practice result

Practice set (10 instances, 16–18 move scrambles, par = scramble length − 2): 10/10 solved, mean 19.6 moves, ≈ 677,000 / 1,000,000 — comfortably above the house baseline (564,967).

## License

MIT — see `LICENSE`.
