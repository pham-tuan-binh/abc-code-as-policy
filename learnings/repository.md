# What was removed, and the fixed eval rows

This repository is a snapshot of the folder `abc-halo/` of the competition repository (a fork of Halo), taken on
Dec 12, 2026 without its history. The layout is in the [README](../README.md). The code below was removed from that
folder on Dec 11-12, before the snapshot; the lessons cite its files by the paths they had.

| Removed | Lesson |
|---|---|
| `baseline-sample/` (base-model probes, signal, depth, resets, reasoning, percept, warm-start studies) | [base-model.md](base-model.md), [harness-contract.md](harness-contract.md), [teacher-data.md](teacher-data.md) |
| `experiments/grpo-pilot`, `gemma-grpo`, the control runs of `gemma-rl` | [rl.md](rl.md) |
| `experiments/gemma-warm`, `gemma-v6` to `gemma-v6e`, `frontier`, `infra/sft/` (the teacher version chain) | [teacher-data.md](teacher-data.md), [results.md](results.md) |
| `traj2code` and `make_traj_dataset.py` (recordings to code) | [teacher-data.md](teacher-data.md) |
| `experiments/smoke27`, `halo-gpu-2026-12-03`, `infra/modal/`, `benchmarks/` | [infrastructure.md](infrastructure.md), [base-model.md](base-model.md) |
| 9B, Qwen and pilot configs, the `full` and `smoke-gpu` profiles | [base-model.md](base-model.md), [rl.md](rl.md) |

Kept and moved: `experiments/one` became stage 1, `experiments/gemma-rl` stage 2, `experiments/selfwin` stage 3,
and their result summaries moved to `results/`.

## The fixed eval rows

The three fixed-row files (reach seed 1602, touch and grasp_lift seed 1603, full tasks seed 1604) are not in the
repository. `evaluation/fixed_rows.sh` regenerates them and checks them against `evaluation/fixed-rows.sha256`.
On Dec 11 the `--local` mode, on a CPU workstation with the pinned ABC checkout, produced all three files with
the pinned hashes.
