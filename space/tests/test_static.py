"""Static files: the gzip copy goes to a browser that takes it, with the type of the file it stands for."""

from __future__ import annotations

import gzip
from pathlib import Path

import pytest

pytest.importorskip(
    "starlette"
)  # the server's libraries: in the image, not in the training environment

from abc_space.static import Static, data_cache, precompress, web_cache  # noqa: E402
from starlette.applications import Starlette  # noqa: E402
from starlette.routing import Mount  # noqa: E402
from starlette.testclient import TestClient  # noqa: E402


def test_gzip_copy_type_and_cache(tmp_path: Path) -> None:
    (tmp_path / "vendor").mkdir()
    (tmp_path / "app.js").write_text("export const a = 1;\n" * 200)
    (tmp_path / "vendor/engine.wasm").write_bytes(b"\0asm" + bytes(4000))
    (tmp_path / "mesh.bin.gz").write_bytes(gzip.compress(b"mesh"))
    precompress(tmp_path)
    assert not (tmp_path / "mesh.bin.gz.gz").exists()
    client = TestClient(Starlette(routes=[Mount("/", Static(tmp_path, web_cache))]))

    js = client.get("/app.js", headers={"accept-encoding": "gzip"})
    assert js.headers["content-encoding"] == "gzip"
    assert js.headers["content-type"].startswith("text/javascript")
    assert js.headers["cache-control"] == "no-cache"
    assert js.text == "export const a = 1;\n" * 200
    assert int(js.headers["content-length"]) < 400

    wasm = client.get("/vendor/engine.wasm", headers={"accept-encoding": "gzip"})
    assert wasm.headers["content-type"] == "application/wasm"
    assert wasm.headers["cache-control"] == "public, max-age=86400"

    plain = client.get("/app.js", headers={"accept-encoding": "identity"})
    assert "content-encoding" not in plain.headers
    assert int(plain.headers["content-length"]) == 4000

    again = client.get(
        "/app.js", headers={"accept-encoding": "gzip", "if-none-match": js.headers["etag"]}
    )
    assert again.status_code == 304


def test_only_hashed_data_is_kept_forever() -> None:
    assert "immutable" in data_cache("assets/0a11.bin.gz")
    assert "immutable" in data_cache("scenes/0afb-1e3d/twin.mjb")
    assert data_cache("index.json") == "no-cache"
    assert data_cache("episodes/x/episode.json") == "no-cache"
