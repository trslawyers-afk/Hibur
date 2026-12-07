"""All settings come from environment variables (see docker-compose.yml / .env)."""
import os
from dataclasses import dataclass, field


def _env(name: str, default: str = "") -> str:
    return os.environ.get(name, default).strip()


@dataclass(frozen=True)
class Config:
    database_url: str = field(default_factory=lambda: _env("DATABASE_URL", "postgres://hibur:hibur@localhost:5432/hibur"))

    # Storage (S3-compatible, same bucket the web app uses)
    s3_endpoint: str = field(default_factory=lambda: _env("S3_ENDPOINT", "http://localhost:9000"))
    s3_region: str = field(default_factory=lambda: _env("S3_REGION", "us-east-1"))
    s3_bucket: str = field(default_factory=lambda: _env("S3_BUCKET", "hibur-recordings"))
    s3_access_key: str = field(default_factory=lambda: _env("S3_ACCESS_KEY", "hibur"))
    s3_secret_key: str = field(default_factory=lambda: _env("S3_SECRET_KEY", ""))

    # Transcription: "faster_whisper" (local, free) | "openai_compatible" (any Whisper-style API)
    transcription_provider: str = field(default_factory=lambda: _env("TRANSCRIPTION_PROVIDER", "faster_whisper"))
    # ivrit-ai's Hebrew fine-tune of Whisper large-v3-turbo, converted for faster-whisper
    whisper_model: str = field(default_factory=lambda: _env("WHISPER_MODEL", "ivrit-ai/whisper-large-v3-turbo-ct2"))
    whisper_device: str = field(default_factory=lambda: _env("WHISPER_DEVICE", "cpu"))  # cpu | cuda
    whisper_compute_type: str = field(default_factory=lambda: _env("WHISPER_COMPUTE_TYPE", "int8"))
    # Default: half of the CPU cores, so live meetings and recordings on the same machine stay smooth
    whisper_cpu_threads: int = field(
        default_factory=lambda: int(_env("WHISPER_CPU_THREADS", "0") or 0) or max(1, (os.cpu_count() or 2) // 2)
    )
    transcription_api_url: str = field(default_factory=lambda: _env("TRANSCRIPTION_API_URL"))
    transcription_api_key: str = field(default_factory=lambda: _env("TRANSCRIPTION_API_KEY"))
    transcription_api_model: str = field(default_factory=lambda: _env("TRANSCRIPTION_API_MODEL", "whisper-1"))

    # Summary LLM: "ollama" (local, free) | "openai_compatible" | "anthropic" | "none"
    llm_provider: str = field(default_factory=lambda: _env("LLM_PROVIDER", "ollama"))
    ollama_url: str = field(default_factory=lambda: _env("OLLAMA_URL", "http://localhost:11434"))
    ollama_model: str = field(default_factory=lambda: _env("OLLAMA_MODEL", "gemma3:4b"))
    ollama_num_ctx: int = field(default_factory=lambda: int(_env("OLLAMA_NUM_CTX", "8192")))
    llm_api_url: str = field(default_factory=lambda: _env("LLM_API_URL", "https://api.openai.com/v1"))
    llm_api_key: str = field(default_factory=lambda: _env("LLM_API_KEY"))
    llm_api_model: str = field(default_factory=lambda: _env("LLM_API_MODEL"))
    anthropic_api_key: str = field(default_factory=lambda: _env("ANTHROPIC_API_KEY"))
    anthropic_model: str = field(default_factory=lambda: _env("ANTHROPIC_MODEL", "claude-sonnet-5-5"))

    # Long transcripts are summarized in chunks of about this many characters
    summary_chunk_chars: int = field(default_factory=lambda: int(_env("SUMMARY_CHUNK_CHARS", "6000")))
    poll_seconds: float = field(default_factory=lambda: float(_env("POLL_SECONDS", "5")))
    max_attempts: int = field(default_factory=lambda: int(_env("MAX_ATTEMPTS", "3")))
