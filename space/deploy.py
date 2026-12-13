"""Publish the Space and its recordings to HuggingFace. Run only on the participant's word.

    hf auth login                       # a write token, the participant's own
    python space/deploy.py --space <owner>/<space> --dataset <owner>/<dataset> \
        --recordings <bundle from abc_space.curate> [--public] [--image-tag <commit>]

1. Uploads the recordings (``index.json``, ``episodes/``, ``scenes/``, ``assets/``) to the dataset repo.
2. Uploads the Space (Docker SDK, CPU): ``space/README.md`` and a Dockerfile that starts from the image the
   repository's workflow publishes, ``ghcr.io/pham-tuan-binh/abc-code-as-policy:<tag>``, which must be public.
3. Sets the Space variable ``ABC_SPACE_DATA_REPO`` to the dataset at the uploaded revision, so the Space
   downloads the recordings at start and the browser loads their frames from the Hub.
Both repos are created private unless ``--public``; a private Space then needs the secret ``HF_TOKEN`` (read
access to the dataset) and serves the frames itself, since visitors' browsers cannot read a private repo. The
model endpoint is set separately as Space secrets (``ABC_SPACE_BASE_URL``, ``ABC_SPACE_MODEL``,
``ABC_SPACE_API_KEY``) by the participant; nothing here reads or writes a key.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

IMAGE = "ghcr.io/pham-tuan-binh/abc-code-as-policy"
SPACE = Path(__file__).resolve().parent


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--space", required=True, help="owner/name of the Space repo")
    p.add_argument("--dataset", required=True, help="owner/name of the recordings dataset repo")
    p.add_argument(
        "--recordings", type=Path, required=True, help="the folder abc_space.curate wrote"
    )
    p.add_argument(
        "--public", action="store_true", help="create the repos public (default: private)"
    )
    p.add_argument(
        "--image-tag", default="latest", help="tag of the published image: latest or a commit"
    )
    p.add_argument(
        "--hardware", default="cpu-upgrade", help="Space hardware (see the README's Hardware)"
    )
    args = p.parse_args()
    from huggingface_hub import HfApi  # noqa: PLC0415

    if not (args.recordings / "index.json").is_file():
        raise SystemExit(
            f"{args.recordings} has no index.json: build it with python -m abc_space.curate"
        )
    api = HfApi()
    private = not args.public
    api.create_repo(args.dataset, repo_type="dataset", private=private, exist_ok=True)
    commit = api.upload_folder(
        repo_id=args.dataset,
        repo_type="dataset",
        folder_path=args.recordings,
        allow_patterns=["index.json", "episodes/**", "scenes/**", "assets/**"],
        commit_message="Recordings for the ABC code-as-policy viewer",
    )
    revision = commit.oid
    api.create_repo(
        args.space, repo_type="space", space_sdk="docker", private=private, exist_ok=True
    )
    for name, content in (
        ("README.md", (SPACE / "README.md").read_bytes()),
        ("Dockerfile", f"FROM {IMAGE}:{args.image_tag}\n".encode()),
    ):
        api.upload_file(
            path_or_fileobj=content,
            path_in_repo=name,
            repo_id=args.space,
            repo_type="space",
            commit_message=f"Image {args.image_tag}",
        )
    api.add_space_variable(args.space, "ABC_SPACE_DATA_REPO", f"{args.dataset}@{revision}")
    if (
        private
    ):  # visitors' browsers cannot read a private dataset: the Space serves the frames itself
        api.add_space_variable(args.space, "ABC_SPACE_DATA_FRAMES", "server")
        print(
            "private: set the Space secret HF_TOKEN (read access to the dataset) before it starts"
        )
    api.request_space_hardware(args.space, args.hardware)
    print(
        json.dumps(
            {
                "space": args.space,
                "dataset": args.dataset,
                "revision": revision,
                "image": args.image_tag,
            }
        )
    )


if __name__ == "__main__":
    main()
