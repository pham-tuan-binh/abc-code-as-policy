"""Fetch the browser viewer's libraries at pinned versions into ``<out>/vendor``: MuJoCo's WebAssembly build
(the same release as the simulator, so a compiled model saved here loads there), three.js, marked (the
writeup page's Markdown) and the two fonts (Inter and JetBrains Mono, variable, latin), so the pages fetch
nothing from another site.

    python space/web_vendor.py <out>     # standard library only; checks npm's sha512 of each tarball
"""

from __future__ import annotations

import base64
import hashlib
import io
import sys
import tarfile
import urllib.request
from pathlib import Path

#: (tarball URL, npm sha512 integrity, {file in the package: file under vendor/}).
PACKAGES = (
    (
        "https://registry.npmjs.org/@mujoco/mujoco/-/mujoco-3.8.1.tgz",
        "sha512-uIIUcdAHG48N2UBmL/iLuBoAxH1xbTs/HaJthQd5euLvk44p9ivJ5wCc+IsnqgstpCdmCZAgx2l1WGwFyxErTQ==",
        {
            "package/mujoco.js": "mujoco/mujoco.js",
            "package/mujoco.wasm": "mujoco/mujoco.wasm",
            "package/LICENSE": "mujoco/LICENSE",
        },
    ),
    (
        "https://registry.npmjs.org/three/-/three-0.170.0.tgz",
        "sha512-FQK+LEpYc0fBD+J8g6oSEyyNzjp+Q7Ks1C568WWaoMRLW+TkNNWmenWeGgJjV105Gd+p/2ql1ZcjYvNiPZBhuQ==",
        {
            "package/build/three.module.min.js": "three/three.module.min.js",
            "package/examples/jsm/controls/OrbitControls.js": "three/OrbitControls.js",
            "package/LICENSE": "three/LICENSE",
        },
    ),
    (
        "https://registry.npmjs.org/marked/-/marked-15.0.12.tgz",
        "sha512-8dD6FusOQSrpv9Z1rdNMdlSgQOIP880DHqnohobOmYLElGEqAL/JvxvuxZO16r4HtjTlfPRDC1hbvxC9dPN2nA==",
        {
            "package/lib/marked.esm.js": "marked/marked.esm.js",
            "package/LICENSE.md": "marked/LICENSE.md",
        },
    ),
    (
        "https://registry.npmjs.org/@fontsource-variable/inter/-/inter-5.3.1.tgz",
        "sha512-McJ04rv2/XRd98ijTMKdCTKTDn3DLEiKQ3ZwZ2/DZ+SZPLDVyBkmECYEOV322SwIljiiUzis+IZ6NxZ7+bUPQQ==",
        {
            "package/files/inter-latin-wght-normal.woff2": "fonts/inter-latin-wght-normal.woff2",
            "package/LICENSE": "fonts/inter-LICENSE",
        },
    ),
    (
        "https://registry.npmjs.org/@fontsource-variable/jetbrains-mono/-/jetbrains-mono-5.3.1.tgz",
        "sha512-vMT6GZLekHGSS+WxmiIcIiA7rStudDPKVMNezDVonS/8cVB12vyF0bhGAHWWBJuTq4c8VYf36/N+eMLhlPsQBg==",
        {
            "package/files/jetbrains-mono-latin-wght-normal.woff2": "fonts/jetbrains-mono-latin-wght-normal.woff2",
            "package/LICENSE": "fonts/jetbrains-mono-LICENSE",
        },
    ),
)


def fetch(out: Path) -> None:
    for url, integrity, files in PACKAGES:
        blob = urllib.request.urlopen(url, timeout=120).read()
        digest = "sha512-" + base64.b64encode(hashlib.sha512(blob).digest()).decode()
        if digest != integrity:
            raise SystemExit(f"{url}: expected {integrity}, got {digest}")
        with tarfile.open(fileobj=io.BytesIO(blob), mode="r:gz") as tar:
            names = set(tar.getnames())
            for src, dst in files.items():
                if src not in names:
                    if "LICENSE" in src:
                        continue  # the package names its licence in package.json only
                    raise SystemExit(f"{url}: no {src}")
                target = out / "vendor" / dst
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(tar.extractfile(src).read())


if __name__ == "__main__":
    fetch(Path(sys.argv[1]))
