"""Transcription providers. Default: faster-whisper running locally (free)."""
from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Callable, Protocol

import httpx

from .config import Config

log = logging.getLogger(__name__)


@dataclass
class Segment:
    start: float
    end: float
    text: str


@dataclass
class TranscriptResult:
    language: str | None
    segments: list[Segment]
    model: str

    @property
    def text(self) -> str:
        return "\n".join(s.text for s in self.segments)


ProgressFn = Callable[[float], None]  # 0.0 – 1.0


class TranscriptionProvider(Protocol):
    def transcribe(self, audio_path: str, language: str | None, on_progress: ProgressFn) -> TranscriptResult: ...


class FasterWhisperProvider:
    """Local Whisper. The model (~1.6 GB) downloads once into the /models volume."""

    def __init__(self, cfg: Config):
        self.cfg = cfg
        self._model = None

    def _load(self):
        if self._model is None:
            from faster_whisper import WhisperModel

            log.info("loading whisper model %s (%s/%s)", self.cfg.whisper_model, self.cfg.whisper_device, self.cfg.whisper_compute_type)
            self._model = WhisperModel(
                self.cfg.whisper_model,
                device=self.cfg.whisper_device,
                compute_type=self.cfg.whisper_compute_type,
                cpu_threads=self.cfg.whisper_cpu_threads,
            )
        return self._model

    def transcribe(self, audio_path: str, language: str | None, on_progress: ProgressFn) -> TranscriptResult:
        model = self._load()
        segments_iter, info = model.transcribe(
            audio_path,
            language=language,
            beam_size=5,
            vad_filter=True,  # skip silence → faster and fewer hallucinations
            condition_on_previous_text=False,
        )
        out: list[Segment] = []
        for s in segments_iter:
            text = s.text.strip()
            if text:
                out.append(Segment(start=round(s.start, 2), end=round(s.end, 2), text=text))
            if info.duration:
                on_progress(min(1.0, s.end / info.duration))
        return TranscriptResult(language=info.language, segments=out, model=self.cfg.whisper_model)


class OpenAICompatibleTranscriptionProvider:
    """Any API that implements POST /audio/transcriptions (OpenAI, Groq, a self-hosted server...)."""

    def __init__(self, cfg: Config):
        if not cfg.transcription_api_url:
            raise ValueError("TRANSCRIPTION_API_URL is required for the openai_compatible provider")
        self.cfg = cfg

    def transcribe(self, audio_path: str, language: str | None, on_progress: ProgressFn) -> TranscriptResult:
        data = {"model": self.cfg.transcription_api_model, "response_format": "verbose_json"}
        if language:
            data["language"] = language
        with open(audio_path, "rb") as f:
            r = httpx.post(
                self.cfg.transcription_api_url.rstrip("/") + "/audio/transcriptions",
                headers={"Authorization": f"Bearer {self.cfg.transcription_api_key}"},
                data=data,
                files={"file": (audio_path.rsplit("/", 1)[-1], f)},
                timeout=3600,
            )
        r.raise_for_status()
        body = r.json()
        segs = [Segment(round(s["start"], 2), round(s["end"], 2), s["text"].strip()) for s in body.get("segments", []) if s["text"].strip()]
        if not segs and body.get("text"):
            segs = [Segment(0, 0, body["text"].strip())]
        on_progress(1.0)
        return TranscriptResult(language=body.get("language", language), segments=segs, model=self.cfg.transcription_api_model)


def make_transcriber(cfg: Config) -> TranscriptionProvider:
    if cfg.transcription_provider == "openai_compatible":
        return OpenAICompatibleTranscriptionProvider(cfg)
    return FasterWhisperProvider(cfg)
