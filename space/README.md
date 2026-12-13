---
title: ABC code-as-policy
emoji: 🦾
colorFrom: blue
colorTo: gray
sdk: docker
app_port: 7860
pinned: false
license: apache-2.0
short_description: Watch and drive a VLM that controls two robot arms
---

# ABC code-as-policy: episode viewer and live simulator

A vision-language model (Gemma 4 26B-A4B with a LoRA, post-trained with Halo for the White Circle Halo
Competition) drives the two arms of ABC-Sim (MuJoCo) by writing one Python cell per turn against a small SDK.
This Space shows recorded episodes and lets a visitor play the model's role in the real simulator.

- **Episodes** replay in the browser. MuJoCo's own WebAssembly build (3.8.1, the simulator's release) sets each
  recorded state and three.js draws it; no server work per frame. The page is a panel on the left (the episode
  picker, which says which of how many is on screen and lists every episode with who wrote its replies and how it ended; the state; the turns as they
  happened up to the playhead: the task, the start, then each turn's plan, code with the running line marked,
  the result the model read and the frames it saw; play and a one-row timeline) and the robot on the right (the
  model's three cameras, one large, drawn from the state; each arm's joints over the last 10 s). Keys: space,
  the arrows, `[` `]` (turns), Home, End. `?r=<episode id>` opens an episode, `?t=<seconds>` seeks.
- **Live** (`?live`) starts a session in the real harness on the server and plays an episode turn by turn: the
  same `AbcCodeEnvironment`, sandbox, tools and budgets as the model, under contract v3 (silent cap of 20 turns,
  `minimal_v2_unaided`). Before the first episode the panel says what Run will do. Its controls are named: the
  task, the player (the model or the scripted teacher), and, while the model plays, a line that says what will
  answer (the Space's model: ready, starting or none; or the visitor's server) above the three fields of the
  visitor's own OpenAI-compatible endpoint (the key stays in the tab). Run with the Space's model while it starts
  waits for it, at most ten minutes, with the time in the state box. A fresh scene the environment refuses at
  reset is drawn again with the next seed (six tries).
- **The header** holds the title and the four views as tabs, the one on screen marked: the episodes, the live
  simulator, the writeup (`/writeup.html`, which renders `WRITEUP.md`) and the advanced view (`advanced.html`),
  which keeps every stream as its own view, a multi-row timeline and a cell editor to play the model's role by
  hand. Each view's controls are in the view.
- The look follows one design (near-black, square corners, 1px lines, one 12px step, 40px controls, Inter and
  JetBrains Mono bundled); the tokens are in `web/base.css`. Under 1024px the page asks for a desktop.

## Run it locally

```bash
docker compose up -d --build     # from the repository root: http://localhost:7860, CPU only
```

The image is the repository's root `Dockerfile`; `compose.yaml` downloads the recordings from the public dataset
`binhpham/abc-code-as-policy-recordings` at start. To use a local bundle instead, mount it at `/data` and set
`ABC_SPACE_DATA_REPO` to an empty value. Every setting is an environment variable (`abc_space/config.py`).

The recordings are a build product, not part of the repository:

```bash
python -m abc_space.curate space/curated.yaml --out <recordings>   # with Halo, the packages and ABC_ROOT importable
```

`curated.yaml` lists the episodes. `curate` fetches each source (a teacher episode folder, `gs://` at build time; a
judged-eval or `rollouts.py` eval record), re-executes every recorded reply through the harness, and writes
`index.json`, `episodes/<id>/{episode.json,timeline.bin.gz,images/}`, `scenes/<key>/{twin.mjb,scene.json}` and
content-addressed `assets/`. Each turn keeps the recorded result next to the re-executed one with a verdict
(`same`; `rounding`, each number moved by one unit of its last printed digit; `differs`).

A static copy of the viewer needs no server at all: serve `space/web/` (after `python space/web_vendor.py space/web`) with the
recordings under `web/data/`; the live simulator is then disabled.

## How it is built

| Module | Owns |
| --- | --- |
| `abc_space/episodes.py` | the one reader of recorded episodes (teacher traces, judged-eval and `rollouts.py` records) |
| `abc_space/replay.py` | re-executing a recording through `AbcCodeEnvironment` and writing its bundle |
| `abc_space/timeline.py` | qpos at every control step, the moves and looks, the plotted series |
| `abc_space/scene.py` | the browser's kinematic twin (`twin.mjb`) and visual assets of a live scene |
| `abc_space/session.py` | live sessions and their limits |
| `abc_space/model.py` | the served model behind an OpenAI-compatible endpoint |
| `abc_space/server.py` | static files and the API (`/api/config`, `/api/tasks`, `/api/sessions/...`) |
| `abc_space/config.py` | every setting, from the environment (table in the module docstring) |
| `web/` | the viewer: `engine.js` (MuJoCo WASM + three.js), `data.js` (recordings, lookups, the live-session client) and `text.js` (escaping, Python highlighting, Markdown) shared by the page (`index.html`, `minimal.js`; `picker.js` the episode picker, `turns.js` the turns, `strip.js` the timeline, `jointplot.js` the joint plots, `splitter.js` the drag handles) and the advanced view (`advanced.html`, `app.js`, `live.js`, `layout.js`, `timepanel.js`, `plots.js`); `shell.js` is the header and its tabs on every page, `base.css` the tokens and fonts of all three |

The twin is built from the live, post-perturbation compiled model with `MjSpec`: the same bodies, joints, qpos
layout, geom frames and cameras, without meshes, textures or collision data (8-12 KB gzipped). Its geom and camera
poses match the simulator's kinematics; `tests/test_replay.py` checks every drawn geom against the simulator at
sampled frames of a live episode. The browser draws meshes and textures from content-addressed files that scenes
share. It is a WebGL drawing, not the simulator's renderer: the camera tiles on the right are drawn in the
browser, and the frames the model saw are always the recorded ones, shown in the turns.

The image holds this repository's sources (`space/`, `packages/`, `configs/`) and imports Halo from its public
source at a pinned commit with `patches/halo.patch` applied (Halo's licence is in the image at `/opt/halo`). ABC is
fetched at its pinned commit with sha256-checked assets, and the viewer's libraries (MuJoCo 3.8.1 WASM, three.js 0.170.0, marked 15.0.12) and
fonts (`@fontsource-variable` Inter and JetBrains Mono 5.3.1) by npm sha512 at build time; the pages fetch
nothing from another site.

## Limits and safety

- Cells run in the harness's sandbox: a separate `python -I` process with a scrubbed environment (no Space secret
  reaches it), an import allowlist, no `open`/`eval`/`exec`/`__import__`, an audit hook, rlimits, no new processes,
  a sealed descriptor table (no sockets), Landlock where the kernel allows it, and the harness's 20 s compute cap
  per cell. Tests: `tests/test_session.py` (refusals of `socket`, `open`, `eval`, `__import__`).
- Sessions (`session.py`): 2 simulators at once, a 12 GB budget counted from each task's measured peak, one session
  per browser, 5 minutes idle and 30 minutes in total, 90 s wall clock per step (the session is ended), 2 s
  between cells. The model endpoint's key is a secret, never logged, shown or sent to the browser.

## Measured

On this team's laptop (Ryzen, Radeon 680M integrated), 7-8 Dec 2026. The container ran with `--cpus=2
--memory=16g` (the free CPU Space shape) and OSMesa.

| What | Measured |
| --- | --- |
| image: cold build / rebuild after an app change / size (the earlier, staged build) | 239 s / 3 s / 4.72 GB |
| container start to HTTP 200; idle memory | 1.1 s; 74-130 MiB |
| OSMesa render of one 640x480 frame, 2 CPUs (put_relative, clutter, bottles) | top 598-610 ms, wrist 401-424 ms |
| live session start: first after boot / later | 8.7 s / 2.8-3.9 s; from a recording, plus the replayed turns |
| one teacher turn, cell executed (put_relative, clutter, bottles) | 0.8-3.0 s (the first, multi-look probe, slowest) |
| container memory with one live session (3 families) / after it closes | 1.7-2.7 GB / 1.0-2.2 GB |
| 12 curated recordings re-executed in the image | 102 of 103 turns identical, 1 rounding; state timelines byte-identical to the host's |
| browser: one scene (twin + meshes + textures) | 2.4-4.5 MB, assets shared between scenes |
| browser: cold load of a recording, Chromium, localhost / 25 Mbit/s | 0.4-0.5 s / 4.8-5.4 s (18.5-20.2 MB incl. the 8.9 MB WASM and the PNG frames) |
| browser: scrub, a new state every frame, 4 views + shadows | 44-47 fps, one seek 0.8-2.1 ms |

Hardware: **CPU basic** (2 vCPU, 16 GB) runs the viewer and two live sessions; HuggingFace lists it as free.
CPU upgrade (8 vCPU, 32 GB) would allow more simultaneous sessions; not measured. A static Space (the viewer and
recordings only, no live cells) needs no server and serves any number of visitors. The model runs elsewhere, behind
an OpenAI-compatible endpoint (`ABC_SPACE_BASE_URL`, `ABC_SPACE_MODEL`, `ABC_SPACE_API_KEY` as Space secrets);
without one a visitor's own endpoint or the teacher plays, and the saved model episodes remain.

## Publishing (only on the participant's word)

```bash
hf auth login
python space/deploy.py --space <owner>/<space> --dataset <owner>/<dataset> --recordings <recordings> [--public]
```

It uploads the recordings to a dataset repo, uploads the Space (this README and a one-line Dockerfile that starts
from the published image `ghcr.io/pham-tuan-binh/abc-code-as-policy`, which must be public) and sets
`ABC_SPACE_DATA_REPO` to the uploaded revision: the Space downloads the recordings at start, and visitors' browsers
load the recorded frames from the Hub. A private dataset needs the Space secret `HF_TOKEN`, and the Space then
serves the frames itself. The Space at `binhpham/abc-code-as-policy` was published from an earlier, staged build;
this form of `deploy.py` has not been run.

## Loading

The server sends gzip copies of the page's text and of the MuJoCo engine (8.7 MB, 2.2 MB gzipped), written once by
`abc_space/static.py`. Hash-named scenes and assets are cached for good, the pinned libraries for a day, and the
page's own files are revalidated on each visit. The page starts its scripts, the engine and the first episode at
once, then the scene's files; while those arrive it shows the task, the start turn and the frame recorded at the
episode's start, and the state box names what is still on its way. Measured on the public Space from one machine:
a first visit was ready in about 3 s (5.9 s before these changes), a repeat visit in 0.7 s.

## Tests

```bash
docker run --rm abc-code-as-policy bash -c "pip install -q --user pytest && python -m pytest -q space/tests"   # 30, in the image
```

`test_scene.py` (twin kinematics), `test_replay_compare.py` (verdicts), `test_session.py` (limits, sandbox refusals,
wall-clock cap), `test_replay.py` (determinism, scrubbed geometry), `test_server.py` (API, one session per browser,
the model through a stub endpoint, the first episode's preload list), `test_static.py` (gzip copies, cache lifetimes).

## Known limits

- This repository's image has not been run on HuggingFace hardware: build time, scheduling and Landlock there are
  unverified. The Hub data path was checked locally (`docker compose up`, recordings and frames from the dataset).
- The page was checked in headless Chromium (software GL) at 1440x900 and 1920x1080; it is desktop only (under
  1024px it asks for a desktop and loads nothing else). Not tested: Firefox, WebKit, Safari on macOS. Without WebGL
  the camera tiles say so and the rest works.
- The teacher plays a session only from its start (it keeps every image it has seen), and not full
  `bottle_placement` or `bottle_throw` from a fresh scene.
- `rollouts.py` evals keep no images: those recordings show the frames the re-execution rendered, marked as such.
- In this repository the model path was tested against stub endpoints (`abc_space/stub_server.py` in the tests,
  `pipeline/stub_server.py` as the compose `model` service), not against the served model.
