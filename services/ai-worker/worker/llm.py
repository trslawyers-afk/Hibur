"""LLM providers for summaries. Default: Ollama running locally (free)."""
from __future__ import annotations

import json
import logging
from typing import Protocol

import httpx

from .config import Config

log = logging.getLogger(__name__)


class LLMProvider(Protocol):
    model: str

    def complete_json(self, system: str, user: str, schema: dict) -> str:
        """Returns the model's raw text, which should be a JSON object matching `schema`."""
        ...


class OllamaProvider:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.model = cfg.ollama_model
        self.base = cfg.ollama_url.rstrip("/")

    def ensure_model(self) -> None:
        """Downloads the model on first use (a few GB, once)."""
        tags = httpx.get(f"{self.base}/api/tags", timeout=30).json().get("models", [])
        names = {m.get("name") for m in tags} | {m.get("model") for m in tags}
        if self.model in names or f"{self.model}:latest" in names:
            return
        log.info("pulling ollama model %s (first time only, may take a while)…", self.model)
        with httpx.stream("POST", f"{self.base}/api/pull", json={"model": self.model}, timeout=None) as r:
            r.raise_for_status()
            last = ""
            for line in r.iter_lines():
                if not line:
                    continue
                status = json.loads(line).get("status", "")
                if status != last:
                    log.info("ollama: %s", status)
                    last = status
                if "error" in line:
                    raise RuntimeError(line)

    def complete_json(self, system: str, user: str, schema: dict) -> str:
        r = httpx.post(
            f"{self.base}/api/chat",
            json={
                "model": self.model,
                "stream": False,
                "format": schema,
                "options": {"temperature": 0.2, "num_ctx": self.cfg.ollama_num_ctx},
                "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            },
            timeout=1800,
        )
        r.raise_for_status()
        return r.json()["message"]["content"]


class OpenAICompatibleProvider:
    """OpenAI, OpenRouter, Groq, vLLM, LM Studio… anything with /chat/completions."""

    def __init__(self, cfg: Config):
        if not cfg.llm_api_model:
            raise ValueError("LLM_API_MODEL is required for the openai_compatible provider")
        self.cfg = cfg
        self.model = cfg.llm_api_model

    def complete_json(self, system: str, user: str, schema: dict) -> str:
        r = httpx.post(
            self.cfg.llm_api_url.rstrip("/") + "/chat/completions",
            headers={"Authorization": f"Bearer {self.cfg.llm_api_key}"},
            json={
                "model": self.model,
                "temperature": 0.2,
                "response_format": {"type": "json_object"},
                "messages": [
                    {"role": "system", "content": system + "\nReturn JSON matching this schema: " + json.dumps(schema)},
                    {"role": "user", "content": user},
                ],
            },
            timeout=600,
        )
        r.raise_for_status()
        return r.json()["choices"][0]["message"]["content"]


class AnthropicProvider:
    """Claude via the Anthropic Messages API (paid; only when ANTHROPIC_API_KEY is set)."""

    def __init__(self, cfg: Config):
        if not cfg.anthropic_api_key:
            raise ValueError("ANTHROPIC_API_KEY is required for the anthropic provider")
        self.cfg = cfg
        self.model = cfg.anthropic_model

    def complete_json(self, system: str, user: str, schema: dict) -> str:
        r = httpx.post(
            "https://api.anthropic.com/v1/messages",
            headers={"x-api-key": self.cfg.anthropic_api_key, "anthropic-version": "2023-06-01"},
            json={
                "model": self.model,
                "max_tokens": 4096,
                "system": system + "\nReturn ONLY a JSON object matching this schema: " + json.dumps(schema),
                "messages": [{"role": "user", "content": user}],
            },
            timeout=600,
        )
        r.raise_for_status()
        return "".join(b.get("text", "") for b in r.json()["content"])


def make_llm(cfg: Config) -> LLMProvider | None:
    if cfg.llm_provider == "none":
        return None
    if cfg.llm_provider == "openai_compatible":
        return OpenAICompatibleProvider(cfg)
    if cfg.llm_provider == "anthropic":
        return AnthropicProvider(cfg)
    return OllamaProvider(cfg)
