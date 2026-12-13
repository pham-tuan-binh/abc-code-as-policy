"""The served model behind an OpenAI-compatible endpoint: its state, and one reply per request.

The request is the chat the environment would send (system prompt, every turn, images inline) with the
contract's sampling settings; the reply is whatever the endpoint returns, executed like any other cell.
"""

from __future__ import annotations

import ipaddress
import socket
import time
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import httpx
import yaml

#: How long an endpoint's state is trusted before it is asked again: one that answers, and one that does not
#: (it may be starting, and the browser waits on it).
_STATUS_TTL_S = 30.0
_COLD_TTL_S = 5.0


class ModelUnavailable(RuntimeError):
    """No endpoint configured, or it did not answer in time (cold start, down)."""


def check_public_url(base_url: str) -> str:
    """A visitor's endpoint address, accepted only if it is http(s) and every address its host resolves to
    is a public one: the Space must not be made to call its own network."""
    parts = urlsplit(base_url.strip())
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise ModelUnavailable(
            "The endpoint must be an http(s) address such as http://<ip>:8000/v1."
        )
    try:
        found = socket.getaddrinfo(
            parts.hostname, parts.port or (443 if parts.scheme == "https" else 80)
        )
    except OSError:
        raise ModelUnavailable("The endpoint's host name does not resolve.") from None
    if not found or not all(ipaddress.ip_address(info[4][0]).is_global for info in found):
        raise ModelUnavailable("The endpoint must be on the public internet.")
    return base_url.strip()


class ModelEndpoint:
    def __init__(
        self, base_url: str, model: str, api_key: str, contract: Path, timeout_s: float = 180.0
    ):
        self.base_url = base_url.rstrip("/")
        self.model = model
        self._api_key = api_key
        spec = yaml.safe_load(contract.read_text())
        self.temperature = float(spec.get("rollout_temperature", 0.7))
        self.max_tokens = int(spec.get("rollout_max_tokens", 1536))
        self.timeout_s = timeout_s
        self._status: tuple[float, dict[str, Any]] | None = None

    def __repr__(self) -> str:  # never the key
        return f"ModelEndpoint(model={self.model!r}, configured={self.configured})"

    @property
    def configured(self) -> bool:
        return bool(self.base_url and self.model)

    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self._api_key or 'EMPTY'}"}

    def status(self) -> dict[str, Any]:
        """``off`` (no endpoint configured), ``ready``, or ``cold`` with the reason, for the browser."""
        if not self.configured:
            return {"state": "off", "detail": "No model endpoint is configured for this Space."}
        if self._status:
            ttl = _STATUS_TTL_S if self._status[1]["state"] == "ready" else _COLD_TTL_S
            if time.monotonic() - self._status[0] < ttl:
                return self._status[1]
        try:
            r = httpx.get(f"{self.base_url}/models", headers=self._headers(), timeout=5.0)
            r.raise_for_status()
            out = {"state": "ready", "detail": f"{self.model} is answering."}
        except Exception as exc:
            out = {
                "state": "cold",
                "detail": f"The model endpoint did not answer ({type(exc).__name__}); it may be starting.",
            }
        self._status = (time.monotonic(), out)
        return out

    def reply(self, messages: list[dict[str, Any]]) -> str:
        if not self.configured:
            raise ModelUnavailable("No model endpoint is configured for this Space.")
        plain = {
            "model": self.model,
            "messages": [{"role": m["role"], "content": m["content"]} for m in messages],
            "temperature": self.temperature,
            "top_p": 0.95,
            "max_tokens": self.max_tokens,
        }
        # What our evals send to vLLM: the sampler filters off, reasoning off.
        vllm = {
            **plain,
            "top_k": -1,
            "min_p": 0.0,
            "repetition_penalty": 1.0,
            "chat_template_kwargs": {"enable_thinking": False},
        }
        try:
            r = self._post(vllm)
            if r.status_code in (400, 422):  # an endpoint that is not vLLM refuses the extra fields
                r = self._post(plain)
        except Exception as exc:
            self._status = None
            raise ModelUnavailable(f"The model endpoint failed: {type(exc).__name__}") from None
        if r.status_code != 200:
            self._status = None
            raise ModelUnavailable(f"The model endpoint answered HTTP {r.status_code}.")
        try:
            return r.json()["choices"][0]["message"]["content"] or ""
        except Exception:
            raise ModelUnavailable(
                "The model endpoint's answer was not a chat completion."
            ) from None

    def _post(self, body: dict[str, Any]) -> httpx.Response:
        return httpx.post(
            f"{self.base_url}/chat/completions",
            json=body,
            headers=self._headers(),
            timeout=self.timeout_s,
        )
