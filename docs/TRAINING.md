# Training and reproducing

Everything behind the published model: the data, the three training stages and the evals, each as the one command
it was. To just run the page or the model, see the [README](../README.md); for what we tried and dropped, see
[learnings/](../learnings/README.md).

## Setup: this repository inside a Halo checkout

The environment imports Halo, the training stages call Halo's scripts (`scripts/training/sft.py`, the GRPO trainer,
the streaming merge), and the SkyPilot tasks mount the checkout into Halo's training image. So the commands below
run from the root of a Halo checkout that holds this repository as the folder `abc-halo/`. That is the layout the
code was written and run in, and it is why every script and note writes paths as `abc-halo/...`.

```bash
git clone https://github.com/whitecircle/halo && cd halo
git checkout 2e91de0e3aab1387d608845ecc3ec119c7924775
git clone https://github.com/pham-tuan-binh/abc-code-as-policy abc-halo
git apply abc-halo/patches/halo.patch
```

- **The commit** is the one on Halo's `competition` branch that our code is based on (Halo 1.3.0). The tasks
  install `whitehalo==1.3.0`, which pulls Halo's training image `hopper-1.3.0` and its vLLM image `vllm-0.32.0`;
  the checkout is mounted over the image's own Halo, so the patch takes effect there.
- **The patch** is every change we made to Halo's own files: 28 files, 1,384 lines added. It lets environmental
  GRPO train on turns that carry images (`halo/trainers/grpo/environmental/turn_images.py`,
  `halo/environments/episodes/image_parts.py`, and the config, tokenizer and batch code that use them), with its
  tests and the pages of Halo's docs it touches. Applied to that commit it gives exactly the Halo tree our runs
  used. It is under Halo's licence ([patches/HALO-LICENSE.md](../patches/HALO-LICENSE.md)).
- The Docker image of the README does the same without git: it downloads Halo's source at that commit and applies
  the patch (`Dockerfile`).

Then, on a CPU machine (Halo's `pyproject.toml` requires uv 0.10.5 or newer):

```bash
python abc-halo/run.py setup --assets --halo-cpu   # uv workspace, a CPU Halo venv, ABC-Sim and its assets
python abc-halo/run.py smoke                       # the chain in miniature on CPU with a stub model, about 2 minutes
cd abc-halo && uv run pytest                       # the tests
```

`setup` fetches ABC (our fork of `amazon-far/abc`, at the commit pinned in `pipeline/fetch_abc.py`) and its
simulator assets, about 0.5 GB. Outputs of every command go outside the checkout (`--out`, default `~/abc-runs/`).

## What a rerun needs

- **GCP with H100 spot quota**, through [SkyPilot](https://docs.skypilot.co/): stage 1 and the stage 3 SFT ran on
  4 H100 (`a3-highgpu-4g`), stage 2 on 8 H100 (`a3-highgpu-8g`), each eval and each stage 3 rollout job on 1 H100,
  the teacher's data and the scene draws on CPU machines. Every task file lists the regions it tries and a price
  ceiling.
- **Your own buckets.** The task files hold the settings of the runs we report, with our GCS buckets:
  `abc-one-ckpt-0` (stage 1 checkpoints, eval results, stage 3 state), `abc-ggrpo-ckpt-0` (stage 2),
  `abc-selfwin-ckpt-0` (stage 3 checkpoints), `abc-teacher-v6-0` (the teacher's episodes) and `abc-hfdata-stage-0`
  (staging for the dataset upload). They are not public. A rerun passes its own names (`--env CKPT_BUCKET=...`, the
  `file_mounts` names, `ROOT` for stage 3); each file's header says which.
- **Access to `google/gemma-4-26B-A4B-it`** on Hugging Face, revision `4d7ae4984b7db7de8f8457170b3f1a419ee76d52`.
- The stages are managed spot jobs that resume from their bucket after a preemption. What each run cost and how
  long it took is in its record under `results/`.

## Data

One scripted teacher plays seeded episodes and writes only what the images and the robot state show. One config,
one command; the eight steps are in [dataset/README.md](../dataset/README.md).

```bash
bash abc-halo/dataset/generate.sh abc-halo/dataset/teacher.yaml OUT          # N from the config
N=500 bash abc-halo/dataset/generate.sh abc-halo/dataset/teacher.yaml OUT    # a small run
```

The result is published as [binhpham/abc-code-as-policy](https://huggingface.co/datasets/binhpham/abc-code-as-policy);
stage 1 trains on its `sft` config at a pinned revision, so a rerun of the stages does not need to regenerate it.
`dataset/publish/` holds the scripts that built and uploaded the Hub dataset.

## Stage 1: SFT (`one`)

LoRA rank 32, alpha 64 on the attention projections plus Halo's native expert LoRA, from the base model; learning
rate 1e-4 with a cosine schedule, 8 rows a step, one epoch of 3,980 steps, `max_length` 24,576, seed 0, ZeRO-3 on
4 H100 (`configs/sft-image-lora.yaml`). The job trains, merges and runs its evals.

```bash
sky jobs launch -n abc-one abc-halo/train/sft.sky.yaml -y -d
```

Record: `results/sft/`.

## Stage 2: environmental GRPO (`long12`)

Halo's environmental GRPO in the `abc_code` environment, from the merged SFT model: LoRA rank 64, alpha 128 on
q/k/v/o, 96 episodes a step in groups of 8, a silent 12-turn cap, learning rate 3e-6, stopped at step 70; 8 H100,
six trainer ranks and two rollout servers (`configs/grpo-gemma4-rl-cap12.yaml`).

```bash
sky jobs launch -n abc-ggrpo-long12 abc-halo/train/rl.sky.yaml -y -d
```

What ran job by job, where it deviated from the recipe, and what a rerun cannot repeat:
[results/rl/long12-run.md](../results/rl/long12-run.md).

## Stage 3: SFT on the model's own wins (`selfwin`), the final model

The stage 2 model plays new scenes in deployment mode (only `done()`, a silent 20-turn cap or the physics budget
ends an episode; `configs/signal-v3-cap20-deploy.yaml`) on scenes no eval, teacher episode or GRPO step used. Its
correct wins at or under the median turn count of their rung are mixed with teacher rows, and a fresh LoRA of rank
32 trains from the merged stage 2 model at learning rate 5e-5 for one epoch (1,486 steps) on 4 H100.

```bash
bash abc-halo/train/selfwin.sh            # every step in order: inputs, draw, rollouts, sft
bash abc-halo/train/selfwin.sh rollouts   # one step
```

Records: `results/selfwin/` (the rollouts, the mix, the SFT, the evaluation and the rule it had to pass).

## Evaluation

**Judged eval**, the competition's command: one model on the 100 fixed items and on 100 fresh items drawn from
`--seed`, under the cap-20 contract (`configs/signal-v3-cap20.yaml`). It serves the model with Halo's vLLM image
and needs one GPU and `whitehalo setup --with-vllm`.

```bash
python abc-halo/run.py judged-eval --model google/gemma-4-26B-A4B-it --adapter <adapter> --seed 1
python abc-halo/run.py judged-eval --model binhpham/gemma-4-26B-A4B-abc-code-as-policy \
    --chat-template abc-halo/templates/gemma4-image-nothink.jinja --reasoning-parser '' --seed 1
```

Three seeds for one model as a managed job, and the paired report between models:

```bash
sky jobs launch -n judged3 abc-halo/evaluation/judged3.sky.yaml -y -d --env TAG=<name> --env ADAPTER=<gs:// adapter>
python3 abc-halo/evaluation/judged3_report.py <name-a>=<dir> <name-b>=<dir>
```

**Fixed-rows eval**: 174 fixed rows in three suites, 8 samples a row. The rows are rebuilt from their generator
seeds and checked against pinned hashes; this part needs no GPU and none of our buckets.

```bash
bash abc-halo/evaluation/fixed_rows.sh DIR --local
```

**General check**: 400 fixed text items scored by code, base against tuned
([evaluation/general_check/README.md](../evaluation/general_check/README.md)).

```bash
python3 abc-halo/evaluation/general_check/run.py run --base-url http://127.0.0.1:8000/v1 --model <served id> --out <dir>
```

Records: `results/judged/` (per seed and paired), `results/general/`, and
[learnings/results-final.md](../learnings/results-final.md), one page with every condition through RL step 70.

## Serving

[serve/README.md](../serve/README.md): one H100 spot VM that merges an adapter and serves it, and exactly what a
request must contain. To serve the published weights on your own GPU, use the `model` service of `compose.yaml`.

## What was checked in this repository

This repository is a snapshot of the code that ran; the runs themselves were made from the competition repository
(a fork of Halo with this code at `abc-halo/`). After the move:

- Run here, in a fresh clone of public Halo with this repository as `abc-halo/`: the four setup commands above (the
  patch applies cleanly and the patched tree is identical to the one our runs used), `run.py setup --assets
  --halo-cpu`, `run.py smoke` (every stage exits 0; its stub model scores 0, as it should) and the tests: 586 pass
  with `uv run pytest`, and 631 with Halo importable (`.venv-halo/bin/python -m pytest`, after installing pytest
  into that venv). Also the Docker image with its 26 tests.
- Not rerun from this repository: the dataset generation, the three training stages, the judged, fixed-rows and
  general evals, and the serving task. None of them was changed by the move, but none was started again: they need
  the GPUs and buckets above.
