# The viewer and live simulator on port 7860, CPU only: ABC-Sim (MuJoCo, rendered with OSMesa), the harness and
# the Halo environment, the scripted teacher, and the page with its server.
#
#   docker build -t abc-code-as-policy .
#   docker run --rm -p 7860:7860 -e ABC_SPACE_DATA_REPO=binhpham/abc-code-as-policy-recordings abc-code-as-policy
#
# The model is not in this image: it runs on a GPU behind an OpenAI-compatible endpoint (compose.yaml, service
# `model`). Everything the build fetches is pinned: Halo and ABC by commit, the viewer's libraries by npm sha512.

# Halo at the commit our code ran on, plus our changes to it (patches/halo.patch).
FROM python:3.12.12-slim-bookworm AS halo
ARG HALO_COMMIT=2e91de0e3aab1387d608845ecc3ec119c7924775
RUN apt-get update && apt-get install -y --no-install-recommends patch && rm -rf /var/lib/apt/lists/*
ADD https://codeload.github.com/whitecircle/halo/tar.gz/${HALO_COMMIT} /tmp/halo.tar.gz
COPY patches/halo.patch /tmp/halo.patch
RUN mkdir /opt/halo && tar -xzf /tmp/halo.tar.gz -C /opt/halo --strip-components=1 \
    && patch -d /opt/halo -p1 -s < /tmp/halo.patch

FROM python:3.12.12-slim-bookworm

# OSMesa renders MuJoCo on the CPU: no GPU and no EGL driver is needed.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libosmesa6 libgl1 ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY space/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt

# ABC (our fork of amazon-far/abc) at its pinned commit and its sha256-checked simulator assets.
COPY pipeline/fetch_abc.py /tmp/fetch_abc.py
RUN python /tmp/fetch_abc.py --root /opt/abc && rm /tmp/fetch_abc.py

# Halo is imported from its source tree, not installed: its GPU stack never enters the image.
COPY --from=halo /opt/halo /opt/halo

# uid 1000 is the user Hugging Face Spaces run a container as.
RUN useradd -m -u 1000 user
USER user
ENV HOME=/home/user \
    PYTHONPATH=/home/user/app/space:/home/user/app/packages/abc-harness/src:/home/user/app/packages/abc-rl/src:/home/user/app/packages/abc-halo-env/src:/opt/halo \
    PYTHONUNBUFFERED=1 \
    ABC_ROOT=/opt/abc \
    MUJOCO_GL=osmesa \
    PYOPENGL_PLATFORM=osmesa \
    HF_HUB_DISABLE_TELEMETRY=1 \
    HALO_TORCH_NUM_THREADS=1 \
    ABC_SPACE_DATA=/data \
    ABC_SPACE_WORKDIR=/tmp/abc-space
WORKDIR /home/user/app

# The viewer's libraries and fonts at pinned versions (MuJoCo 3.8.1 WebAssembly, three.js 0.170.0, marked 15.0.12).
COPY --chown=user space/web_vendor.py space/web_vendor.py
RUN python space/web_vendor.py space/web
COPY --chown=user . .
# A gzip copy of the viewer's text and WebAssembly, so the server need not write them at each start.
RUN python -c "from pathlib import Path; from abc_space.static import precompress; precompress(Path('space/web'))"

EXPOSE 7860
CMD ["python", "-m", "abc_space.server"]
