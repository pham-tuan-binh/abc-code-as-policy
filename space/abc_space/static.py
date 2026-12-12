"""Static files that load fast: a gzip copy of text and WebAssembly, and a cache lifetime per path.

``precompress`` writes ``name.gz`` next to each compressible file once, at start; ``Static`` sends that copy to a
browser that takes gzip, and adds the ``Cache-Control`` its ``cache`` function gives for the path.
"""

from __future__ import annotations

import gzip
import mimetypes
from collections.abc import Callable
from pathlib import Path

from starlette.concurrency import run_in_threadpool
from starlette.datastructures import Headers
from starlette.responses import Response
from starlette.staticfiles import StaticFiles
from starlette.types import Scope

# What gzip shrinks. Meshes and timelines are gzipped already (``.bin.gz``); images are compressed formats.
COMPRESSIBLE = {".js", ".css", ".html", ".json", ".md", ".wasm", ".mjb"}
REVALIDATE = "no-cache"  # kept by the browser, checked against the ETag on each use
DAY = "public, max-age=86400"
FOREVER = "public, max-age=31536000, immutable"


def precompress(directory: Path) -> None:
    """Write ``name.gz`` beside every compressible file under ``directory`` that has none newer than itself."""
    for path in directory.rglob("*"):
        if path.suffix not in COMPRESSIBLE or not path.is_file():
            continue
        target = path.with_name(path.name + ".gz")
        try:
            if target.exists() and target.stat().st_mtime >= path.stat().st_mtime:
                continue
            target.write_bytes(gzip.compress(path.read_bytes(), compresslevel=9, mtime=0))
        except OSError:  # a read-only folder: its files go out as they are
            return


class Static(StaticFiles):
    def __init__(self, directory: Path, cache: Callable[[str], str]) -> None:
        super().__init__(directory=directory)
        self.cache = cache

    async def get_response(self, path: str, scope: Scope) -> Response:
        zipped = False
        if Path(path).suffix in COMPRESSIBLE and "gzip" in Headers(scope=scope).get(
            "accept-encoding", ""
        ):
            _, stat = await run_in_threadpool(self.lookup_path, path + ".gz")
            zipped = stat is not None
        response = await super().get_response(path + ".gz" if zipped else path, scope)
        if response.status_code not in (200, 304):
            return response
        if zipped:
            response.headers["content-encoding"] = "gzip"
            kind = mimetypes.guess_type(path)[0] or "application/octet-stream"
            text = kind.startswith("text/") or kind == "application/json"
            response.headers["content-type"] = f"{kind}; charset=utf-8" if text else kind
        response.headers["vary"] = "Accept-Encoding"
        response.headers["cache-control"] = self.cache(path)
        return response


def web_cache(path: str) -> str:
    """The pinned libraries and fonts keep for a day; the page's own files are checked on each visit."""
    return DAY if path.startswith("vendor/") else REVALIDATE


def data_cache(path: str) -> str:
    """Assets are named by their hash and scenes by their key, so they never change; the rest is checked."""
    return FOREVER if path.startswith(("assets/", "scenes/")) else REVALIDATE
