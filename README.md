# ABC Code-as-Policy

Train and evaluate a vision-language model that controls two YAM arms in ABC-Sim. The model receives a task, camera images and robot state. Each turn it writes one Python cell to inspect the scene or move an arm. The simulator returns the cell output, updated state and requested images.

[Live demo](https://huggingface.co/spaces/binhpham/abc-code-as-policy) · [Model weights](https://huggingface.co/binhpham/gemma-4-26B-A4B-abc-code-as-policy) · [Training data](https://huggingface.co/datasets/binhpham/abc-code-as-policy) · [Training guide](docs/TRAINING.md)

## Run with Docker

```bash
curl -O https://raw.githubusercontent.com/pham-tuan-binh/abc-code-as-policy/main/compose.yaml
docker compose pull
docker compose up -d
```

Open [localhost:7860](http://localhost:7860) to replay recorded episodes. To run a new scene, open **Live**, choose **teacher**, and start the episode. Both modes run on CPU. The container downloads the recordings on first start.

![Five-turn reach on a held-out Lego scene](docs/figures/episode.gif)

### Run the model

Clone the repository so the server can load the chat template. Local inference requires Docker, the NVIDIA Container Toolkit and one 80 GB NVIDIA GPU.

```bash
git clone https://github.com/pham-tuan-binh/abc-code-as-policy
cd abc-code-as-policy
docker compose --profile gpu up -d
```

The GPU profile downloads about 52 GB of weights and serves the model at `http://127.0.0.1:8000/v1`. Its configuration matches the evaluation server and has been checked with `docker compose config`. An end-to-end GPU run of this Compose profile is still unverified. To use an existing server, set `ABC_SPACE_BASE_URL` and `ABC_SPACE_MODEL` in [the environment file](.env.example). See the [request example](serve/README.md).

## Results

Held-out reach success in simulation, averaged over three seeds with 200 scenes per seed. The episode ends when the task check passes, the model calls `done()`, or it reaches the 20-turn limit.

| Checkpoint | All scenes | Out-of-distribution subset |
|---|---:|---:|
| Base Gemma 4 26B-A4B | 5.3% | 5.3% |
| Supervised fine-tuning (SFT) | 52.2% | 44.0% |
| SFT + GRPO | 56.5% | 49.3% |
| Final, after training on successful rollouts | 61.8% | 56.0% |

On a separate full-task evaluation, the final model completed 16.7% of 336 trials (42 scenes, eight attempts each). There the model had to call `done()` with the task complete. [Evaluation report](results/selfwin/phase3-judged-four-models.md) · [Model card](https://huggingface.co/binhpham/gemma-4-26B-A4B-abc-code-as-policy)

## Repository

| Path | Contents |
|---|---|
| [packages/](packages/) | Python robot interface, simulator wrapper, scripted teacher and Halo environment |
| [dataset/](dataset/) | Generate teacher demonstrations and build the training dataset |
| [train/](train/) | Supervised fine-tuning, GRPO and fine-tuning on successful rollouts |
| [evaluation/](evaluation/) | Reach, full-task and general-capability evaluations |
| [space/](space/) | Episode viewer and live simulator |

To reproduce training, follow the [Halo checkout and setup instructions](docs/TRAINING.md). For CPU development, run `uv sync` and `uv run pytest`. To include simulator tests, first run `uv run python pipeline/fetch_abc.py --root .abc` to fetch ABC and its assets.

## License

Apache-2.0 ([LICENSE](LICENSE)). Third-party material:

- **Halo** ([whitecircle/halo](https://github.com/whitecircle/halo)): the Halo License, which is Apache-2.0 with
  White Circle's supplemental terms. `patches/halo.patch` changes Halo's files and is under that licence
  ([patches/HALO-LICENSE.md](patches/HALO-LICENSE.md)). The image fetches Halo at commit `2e91de0e` and keeps its
  licence files; the `model` service runs Halo's published vLLM image.
- **ABC / ABC-Sim** ([amazon-far/abc](https://github.com/amazon-far/abc), Apache-2.0): the simulator, scenes,
  objects, tasks and success checks. The image fetches my fork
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
