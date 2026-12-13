# ABC code-as-policy

A vision-language model controls the two YAM arms of [ABC-Sim](https://github.com/amazon-far/abc) (MuJoCo) by writing
Python. Each turn it gets a camera image, the robot state and a task, and replies with a short plan and one Python
cell; the cell runs in the simulator, and what it printed and new images come back as the next turn. Nothing tells the
model whether it has succeeded: an episode ends when the model calls `done()`. The model is
`google/gemma-4-26B-A4B-it`, post-trained with [Halo](https://github.com/whitecircle/halo) for the White Circle Halo
Competition.

- **Model:** [binhpham/gemma-4-26B-A4B-abc-code-as-policy](https://huggingface.co/binhpham/gemma-4-26B-A4B-abc-code-as-policy), the merged weights of the final checkpoint
- **Try it in the browser:** [binhpham/abc-code-as-policy](https://huggingface.co/spaces/binhpham/abc-code-as-policy) ([direct link](https://binhpham-abc-code-as-policy.hf.space)): recorded episodes and a live simulator
- **Dataset:** [binhpham/abc-code-as-policy](https://huggingface.co/datasets/binhpham/abc-code-as-policy), the scripted teacher's training rows
- **Recordings:** [binhpham/abc-code-as-policy-recordings](https://huggingface.co/datasets/binhpham/abc-code-as-policy-recordings), the episodes the page replays
- **What we tried and dropped:** [learnings/](learnings/README.md)

![An episode of the final model, replayed in the page](docs/figures/episode.gif)

## Run it

You need Docker. The page, the recorded episodes and the scripted teacher run on a CPU; only the model needs a GPU.

```bash
curl -O https://raw.githubusercontent.com/pham-tuan-binh/abc-code-as-policy/main/compose.yaml
docker compose pull         # prebuilt image from ghcr.io/pham-tuan-binh/abc-code-as-policy
docker compose up -d        # http://localhost:7860
```

Only `compose.yaml` is needed. To build the image yourself instead, clone the repo and run
`docker compose up -d --build`; images are tagged `latest` and by commit
(`ghcr.io/pham-tuan-binh/abc-code-as-policy:<commit>`) if you want to pin one. The image is 4.8 GB. At start the
container downloads the recordings from the public dataset, which took about a minute here.

The page opens on a recorded episode: the picker lists every episode with who wrote its replies and how it ended, and
the turns show the plan, the cell, the result the model read and the frames it saw. The menu's live simulator
(`/?live`) starts a real ABC-Sim scene in the container and plays an episode turn by turn. Choose `teacher` as the
player to watch the scripted teacher; it needs no model.

**The model on your own GPU.** Clone the repo (the model server reads `templates/` from it) and start the `gpu`
profile on a machine with an 80 GB NVIDIA GPU and the
[NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/):

```bash
docker compose --profile gpu up -d     # adds the `model` service; the page's model player then uses it
```

`model` serves the published weights (about 52 GB, downloaded on first start into the `abc-code-as-policy-cache`
volume) as an OpenAI-compatible endpoint, the way our evals serve it: Halo's vLLM 0.32.0 image, our chat template
with reasoning off, a 65,536-token context and at most 24 images per request. It listens on `127.0.0.1:8000`; the
request format is in [serve/README.md](serve/README.md). On our eval machines (one H100) vLLM took 210-220 s to load.

Without the `gpu` profile the page says the model endpoint did not answer, and everything else works. To use an
endpoint that runs elsewhere, set it in `.env` ([.env.example](.env.example)) or in a `compose.override.yaml` next to
`compose.yaml`:

```yaml
services:
  app:
    environment:
      ABC_SPACE_BASE_URL: https://<your endpoint>/v1
      ABC_SPACE_MODEL: <model name there>
      ABC_SPACE_API_KEY: <its key>
```

**One episode from the command line**, with a scripted policy and no model (about 2.5 minutes on a laptop CPU):

```bash
docker compose run --rm app python -m abc_rl.cli run --task handover --policy scripted:handover --seed 23 --out /tmp/run
```

**Without Docker**, see [Development](#development).

**Not tested yet:** the `model` service has not been started on a GPU from this compose file; its configuration
mirrors the server our evals used and was checked only with `docker compose config`.

## How it works

### One turn

The model writes against a small SDK. A cell is plain Python with `np` and `math` preloaded; variables persist
between cells.

| Call | What it does |
|---|---|
| `robot.state()` | tool pose, gripper opening and joints of each arm |
| `robot.move(left=, right=, ...)` | moves the tool of an arm to a position or pose; an unreachable target raises before anything moves |
| `robot.gripper(left=, right=)` | sets the opening, 0 closed to 1 open |
| `robot.look(camera)` | an image from the `top`, `left_wrist` or `right_wrist` camera |
| `show(image, label)` | attaches an image to this turn's result |
| `done(message)` | ends the episode |

The model works unaided: no markers on the fingers, no helper that reports where the gripper is in the image, no
turn count. The cameras are uncalibrated, so it has to measure the map from image to table itself, with probing
motions. Cells run in a sandbox: a separate process with an import allowlist and limits on time, output and
simulated motion (`packages/abc-harness`). The environment that Halo trains and evaluates against is
`packages/abc-halo-env`; `packages/abc-rl` wraps the simulator, the tasks and their success checks.

The tasks are seven ABC-Sim scenes (handover, bottle placement, bottle throw, grab from clutter, put relative,
spelling, sort lego), each with a ladder of shorter tasks cut from it: reach above an object, reach it, touch it,
grasp and lift it, carry it, and then the full task.

### The teacher's data

No recorded demonstrations of this kind existed, so a scripted teacher writes them. It sees the simulator's hidden
state, but writes only what the images and the robot state show, and every cell it writes is executed for real
through the same harness the model uses.

![How the teacher makes one episode into training rows](docs/figures/pipeline.png)

One config and one command produce the whole set ([dataset/README.md](dataset/README.md)).

### Three training stages

1. **SFT** (`one-3980`). LoRA rank 32 from the base model on 31,838 rows of the teacher's data, one epoch of 3,980
   steps at learning rate 1e-4, on 4 H100.
2. **Environmental GRPO** (`long12` step 70). Halo's GRPO in the simulator from the merged SFT model: 96 episodes a
   step, a silent 12-turn cap, stopped at step 70, on 8 H100. The reward is the task's own success measure.
3. **SFT on the model's own wins** (`selfwin-1486`, the final model). The stage 2 model played 18,926 new scenes
   with only `done()` ending an episode; the 8,340 shortest of its correct wins were mixed with 4,170 teacher rows,
   and a fresh LoRA trained from the stage 2 model for one epoch of 1,486 steps at learning rate 5e-5.

Each stage is one command: [docs/TRAINING.md](docs/TRAINING.md).

### Results

The judged eval is the competition's metric: 200 reach items a seed (the same 100 fixed items, plus 50 fresh eval and
50 fresh held-out items drawn from the seed), a silent 20-turn cap, temperature 0.7, one sample per item, seeds 1, 2
and 3. Success is the fraction of episodes whose final state passes the task's own check.

![Success on the judged eval after each stage](docs/figures/staircase.png)

| Model | Mean of 3 seeds | Seeds 1, 2, 3 | Fixed 100 / fresh eval 50 / fresh held-out 50 |
|---|---|---|---|
| base Gemma | 0.053 | 0.070, 0.035, 0.055 | 0.057 / 0.047 / 0.053 |
| after SFT | 0.522 | 0.570, 0.515, 0.480 | 0.563 / 0.520 / 0.440 |
| after SFT + RL | 0.565 | 0.595, 0.535, 0.565 | 0.647 / 0.473 / 0.493 |
| after SFT + RL + its own wins (final) | **0.618** | 0.630, 0.625, 0.600 | 0.660 / 0.593 / 0.560 |

Paired over the same 600 items, with 95 % intervals: final − base +0.565 (+0.525 to +0.605); SFT − base +0.468
(+0.427 to +0.512); RL − SFT +0.043 (+0.002 to +0.088), all of it on the 100 fixed items; final − RL +0.053 (+0.017
to +0.092).

![What training on its own wins changed](docs/figures/selfwin.png)

On 400 general text items scored by code (100 each from IFEval, MMLU, GSM8K and BFCL), base → final: instruction
following 0.88 → 0.89, knowledge 0.82 → 0.83, math 0.93 → 0.95, tool use 0.94 → 0.92 (interval −0.05 to +0.00).

The model's limits: grasping is its weakest skill, the full tasks score far below the reach rungs, and it can call
`done()` with a claim of success while the task has failed. The per-rung numbers in deployment mode are in the
[model card](https://huggingface.co/binhpham/gemma-4-26B-A4B-abc-code-as-policy).

Sources: [results/selfwin/phase3-judged-four-models.md](results/selfwin/phase3-judged-four-models.md) (the table and
the paired differences), [results/selfwin/phase3-eval.md](results/selfwin/phase3-eval.md) (the general check),
[learnings/results-final.md](learnings/results-final.md) (every condition through RL step 70 with its source).

## Repository

```
packages/     abc-harness (the SDK the model writes against, the sandbox), abc-rl (simulator wrapper, tasks, the
              scripted teacher), abc-halo-env (the Halo environment); one uv workspace
dataset/      the teacher's dataset from one config and one command; publish/ builds the Hub dataset
train/        the three stages: sft, rl, selfwin
evaluation/   the judged eval, the fixed-rows eval, the general check, and their reports
serve/        serving a checkpoint on a GPU VM, and exactly what a request must contain
space/        the page and its server (abc_space/, web/), the curated episode list, the Space's deploy script
configs/      the SFT recipe, the GRPO config and the rollout contracts
templates/    the Gemma chat template the model is trained and served with
pipeline/     what run.py runs: the CPU smoke stages, run records, fetch_abc.py, the stub model server
infra/sky/    host and container setup for the SkyPilot tasks
patches/      our changes to Halo's own files as one patch, with Halo's licence
results/      the result records of every stage and eval
learnings/    what we tried, what happened, and the rule we follow now
docs/         the training guide and the figures
tests/        tests of the pipeline and the Halo environment (each package has its own)
run.py        setup, the CPU smoke, and the judged eval's one command
```

To retrain or re-evaluate anything, see [docs/TRAINING.md](docs/TRAINING.md). The training and eval commands run
from a Halo checkout with this repository cloned into it as `abc-halo/`, which is why scripts and notes write paths
as `abc-halo/...`.

## Development

You need [uv](https://docs.astral.sh/uv/). The simulator tests also need ABC's source and assets (a 0.5 GB download,
1.7 GB unpacked); without them those tests skip.

```bash
uv sync
uv run pytest                                       # 548 pass without ABC
uv run python pipeline/fetch_abc.py --root .abc     # ABC at its pinned commit, with its simulator assets
uv run pytest                                       # 586 pass; the tests that run whole episodes are opt-in (-m slow)
docker compose run --rm app bash -c "pip install -q --user pytest && python -m pytest -q space/tests"   # the page's server: 29, in the image
```

The page's server and its tests are described in [space/README.md](space/README.md).

## License

Apache-2.0 ([LICENSE](LICENSE)). Third-party material:

- **Halo** ([whitecircle/halo](https://github.com/whitecircle/halo)): the Halo License, which is Apache-2.0 with
  White Circle's supplemental terms. `patches/halo.patch` changes Halo's files and is under that licence
  ([patches/HALO-LICENSE.md](patches/HALO-LICENSE.md)). The image fetches Halo at commit `2e91de0e` and keeps its
  licence files; the `model` service runs Halo's published vLLM image.
- **ABC / ABC-Sim** ([amazon-far/abc](https://github.com/amazon-far/abc), Apache-2.0): the simulator, scenes,
  objects, tasks and success checks. The image fetches our fork
  [pham-tuan-binh/abc](https://github.com/pham-tuan-binh/abc) at `2ed89fea74c06b7dc168f94a2fd8dc900381e844` (speed and
  memory changes on top of upstream `d0832d12651d1b260a652861a14648dc5f3660c7`) and ABC's simulator assets from ABC's
  own download script. None of it is in this repository.
- **The viewer's libraries**, fetched at build time and not in this repository: MuJoCo 3.8.1 WebAssembly
  (Apache-2.0), three.js 0.170.0 (MIT), marked 15.0.12 (MIT), and the fonts Inter and JetBrains Mono (SIL Open Font
  License 1.1).
- **The model** is derived from `google/gemma-4-26B-A4B-it`; the
  [Gemma 4 licence terms](https://ai.google.dev/gemma/docs/gemma_4_license) apply to the weights.
- **The general check's items** (`evaluation/general_check/items.jsonl.xz`) are drawn from IFEval (Apache-2.0), MMLU
  (MIT), GSM8K (MIT) and the Berkeley Function-Calling Leaderboard (Apache-2.0), at the revisions in
  `evaluation/general_check/sources.json`.
