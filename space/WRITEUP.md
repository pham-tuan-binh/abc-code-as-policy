# ABC Code-as-Policy

*A summary of the work. Every number below is measured; its source is in the repository's `results/`.*

## What and why

A vision-language model controls the two arms of the ABC-Sim robot simulator by writing Python. Each turn it sees
a camera image, the robot state and a task, and answers with a short plan and one Python cell against a small robot
SDK. The cell runs, and what it printed and new camera images come back as the next turn. Nothing tells the model
whether it has succeeded, and it is never told how many turns it has.

The model is `google/gemma-4-26B-A4B-it`, post-trained with [Halo](https://github.com/whitecircle/halo) for the
White Circle Halo Competition (post-training track).

## Method

Three stages, all with Halo.

1. **Supervised fine-tuning** on 31,840 examples written by a scripted teacher in the simulator. The teacher sees
   the simulator's hidden state, but writes down only what the images and the robot state show.
2. **Reinforcement learning** (environmental GRPO) in the simulator, 70 updates of 96 episodes.
3. **Training on its own wins**: the model plays 18,926 new scenes, the 8,340 fastest episodes it ended correctly
   are kept, and it is fine-tuned on them together with 4,170 teacher examples.

## Results

The competition's eval: reach tasks, 200 scenes per seed, three seeds, the same scenes for every model.

| Model | Success rate | Held-out scenes |
| --- | --- | --- |
| base Gemma | 0.053 | 0.053 |
| after SFT | 0.522 | 0.440 |
| after SFT + RL | 0.565 | 0.493 |
| after SFT + RL + its own wins (final) | 0.618 | 0.560 |

Final model against base, scene by scene over 600 scenes: +0.565, 95% interval +0.525 to +0.605.

## How to reproduce

- Model: [binhpham/gemma-4-26B-A4B-abc-code-as-policy](https://huggingface.co/binhpham/gemma-4-26B-A4B-abc-code-as-policy)
- Dataset: [binhpham/abc-code-as-policy](https://huggingface.co/datasets/binhpham/abc-code-as-policy)
- Code: [pham-tuan-binh/abc-code-as-policy](https://github.com/pham-tuan-binh/abc-code-as-policy); the competition submission is [pham-tuan-binh/halo](https://github.com/pham-tuan-binh/halo), a fork of Halo

## Third-party materials

- [Gemma 4 26B-A4B instruction-tuned](https://huggingface.co/google/gemma-4-26B-A4B-it), revision `4d7ae4984b7db7de8f8457170b3f1a419ee76d52`
- [ABC / ABC-Sim](https://github.com/amazon-far/abc) at `d0832d12651d1b260a652861a14648dc5f3660c7`, with its simulator assets
- [Halo](https://github.com/whitecircle/halo) 1.3.0

## Team lead

Team lead: @pham-tuan-binh

## Platforms used

- Halo (White Circle): training, the environment, model merging and serving.
- Google Cloud, through SkyPilot: H100 spot machines for training and evals, CPU machines for the teacher's data.
- Hugging Face: the dataset, the model and this Space.
- OpenRouter: the first pointing test and base-model rollouts.
- GitHub: the code.
- Coding agents: Claude Code and Codex.
