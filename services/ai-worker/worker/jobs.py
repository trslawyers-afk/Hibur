"""Postgres-backed job queue (table ai_jobs, created by the web app's migrations)."""
from __future__ import annotations

import json
from dataclasses import dataclass

import psycopg
from psycopg.rows import dict_row

CLAIM_SQL = """
UPDATE ai_jobs SET status = 'running', stage = 'download', progress = 0,
       attempts = attempts + 1, started_at = now(), error = NULL
WHERE id = (
  SELECT id FROM ai_jobs
  WHERE (status = 'queued')
     -- a worker that crashed mid-job leaves it 'running': retry after 3 hours
     OR (status = 'running' AND started_at < now() - interval '3 hours')
  ORDER BY created_at
  FOR UPDATE SKIP LOCKED
  LIMIT 1
)
RETURNING id, type, recording_id, language, attempts
"""


@dataclass
class Job:
    id: str
    type: str
    recording_id: str
    language: str
    attempts: int


class JobStore:
    def __init__(self, database_url: str):
        self.conn = psycopg.connect(database_url, autocommit=True, row_factory=dict_row)

    def claim(self) -> Job | None:
        row = self.conn.execute(CLAIM_SQL).fetchone()
        return Job(str(row["id"]), row["type"], str(row["recording_id"]), row["language"], row["attempts"]) if row else None

    def progress(self, job_id: str, stage: str, progress: int) -> None:
        self.conn.execute("UPDATE ai_jobs SET stage = %s, progress = %s WHERE id = %s", (stage, progress, job_id))

    def recording(self, recording_id: str) -> dict | None:
        return self.conn.execute(
            "SELECT r.id, r.storage_key, r.owner_id, r.meeting_id, r.status FROM recordings r WHERE r.id = %s",
            (recording_id,),
        ).fetchone()

    def save_transcript(self, rec: dict, language: str | None, text: str, segments: list[dict], model: str) -> None:
        self.conn.execute(
            """
            INSERT INTO transcripts (recording_id, owner_id, meeting_id, language, text, segments, transcription_model)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (recording_id) DO UPDATE SET language = EXCLUDED.language, text = EXCLUDED.text,
              segments = EXCLUDED.segments, transcription_model = EXCLUDED.transcription_model,
              summary = NULL, summary_model = NULL, created_at = now()
            """,
            (rec["id"], rec["owner_id"], rec["meeting_id"], language, text, json.dumps(segments, ensure_ascii=False), model),
        )

    def save_summary(self, recording_id: str, summary: dict, model: str) -> None:
        self.conn.execute(
            "UPDATE transcripts SET summary = %s, summary_model = %s WHERE recording_id = %s",
            (json.dumps(summary, ensure_ascii=False), model, recording_id),
        )

    def finish(self, job_id: str) -> None:
        self.conn.execute(
            "UPDATE ai_jobs SET status = 'done', stage = NULL, progress = 100, finished_at = now() WHERE id = %s", (job_id,)
        )

    def fail(self, job_id: str, error: str, retry: bool) -> None:
        self.conn.execute(
            "UPDATE ai_jobs SET status = %s, error = %s, finished_at = CASE WHEN %s THEN NULL ELSE now() END WHERE id = %s",
            ("queued" if retry else "failed", error[:2000], retry, job_id),
        )
