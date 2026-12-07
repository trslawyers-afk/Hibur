"""
AI worker: picks transcription jobs from Postgres, transcribes the recording locally
(faster-whisper, Hebrew model by ivrit-ai) and writes a summary with a local LLM (Ollama).
"""
from __future__ import annotations

import logging
import os
import tempfile
import time
from dataclasses import asdict

from .config import Config
from .jobs import Job, JobStore
from .llm import OllamaProvider, make_llm
from .storage import download
from .summarize import clean_segments, has_meaningful_content, summarize
from .transcription import make_transcriber

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("ai-worker")


def process(job: Job, cfg: Config, store: JobStore, transcriber, llm) -> None:
    rec = store.recording(job.recording_id)
    if not rec or rec["status"] != "ready":
        raise RuntimeError("recording not found or not ready")
    language = None if job.language == "auto" else job.language

    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "recording.mp4")
        store.progress(job.id, "download", 2)
        download(cfg, rec["storage_key"], path)

        store.progress(job.id, "transcribing", 5)
        last = [0.0]

        def on_progress(p: float) -> None:
            if p - last[0] >= 0.05:  # update the UI every 5%
                last[0] = p
                store.progress(job.id, "transcribing", 5 + int(p * 75))

        started = time.time()
        result = transcriber.transcribe(path, language, on_progress)
        log.info("transcribed %d segments in %.0fs (lang=%s)", len(result.segments), time.time() - started, result.language)

    kept = clean_segments(result.segments)
    if len(kept) != len(result.segments):
        log.info("dropped %d noise/hallucination segments", len(result.segments) - len(kept))
    segments = [asdict(s) for s in kept]
    text = " ".join(s.text.strip() for s in kept).strip()
    store.save_transcript(rec, result.language, text, segments, result.model)

    if llm is not None and has_meaningful_content(kept):
        store.progress(job.id, "summarizing", 85)
        started = time.time()
        try:
            summary = summarize(llm, kept, result.language or language, cfg.summary_chunk_chars)
            store.save_summary(rec["id"], summary, llm.model)
            log.info("summary done in %.0fs", time.time() - started)
        except Exception:
            # The transcript is already saved; a missing summary should not fail the whole job.
            log.exception("summary failed; keeping the transcript without a summary")

    store.finish(job.id)


def main() -> None:
    cfg = Config()
    log.info("starting (transcription=%s, llm=%s)", cfg.transcription_provider, cfg.llm_provider)
    transcriber = make_transcriber(cfg)
    llm = make_llm(cfg)

    store = None
    while store is None:
        try:
            store = JobStore(cfg.database_url)
        except Exception as e:  # database not up yet
            log.info("waiting for database: %s", e)
            time.sleep(3)

    if isinstance(llm, OllamaProvider):
        for attempt in range(60):
            try:
                llm.ensure_model()
                break
            except Exception as e:
                log.info("waiting for ollama (%s)", e)
                time.sleep(5)

    log.info("ready, waiting for jobs")
    while True:
        try:
            job = store.claim()
        except Exception as e:
            log.warning("queue error: %s — reconnecting", e)
            time.sleep(cfg.poll_seconds)
            try:
                store = JobStore(cfg.database_url)
            except Exception:
                pass
            continue
        if not job:
            time.sleep(cfg.poll_seconds)
            continue
        log.info("job %s (%s) recording=%s attempt=%d", job.id, job.type, job.recording_id, job.attempts)
        try:
            process(job, cfg, store, transcriber, llm)
            log.info("job %s done", job.id)
        except Exception as e:
            log.exception("job %s failed", job.id)
            store.fail(job.id, f"{type(e).__name__}: {e}", retry=job.attempts < cfg.max_attempts)


if __name__ == "__main__":
    main()
