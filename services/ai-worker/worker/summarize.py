"""Meeting summary: key points, decisions and action items, in the meeting's language."""
from __future__ import annotations

import json
import re

from .llm import LLMProvider
from .transcription import Segment

SUMMARY_SCHEMA = {
    "type": "object",
    "properties": {
        "summary": {"type": "string"},
        "key_points": {"type": "array", "items": {"type": "string"}},
        "decisions": {"type": "array", "items": {"type": "string"}},
        "action_items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "task": {"type": "string"},
                    "owner": {"type": ["string", "null"]},
                    "due": {"type": ["string", "null"]},
                },
                "required": ["task", "owner", "due"],
            },
        },
    },
    "required": ["summary", "key_points", "decisions", "action_items"],
}

LANG_NAMES = {"he": "Hebrew (עברית)", "en": "English"}


def system_prompt(language: str | None) -> str:
    lang = LANG_NAMES.get(language or "", "the same language as the transcript")
    return (
        "You summarize business meetings from an automatic transcript (it may contain recognition errors; "
        "speakers are not labeled). Be faithful: never invent facts, names, dates or tasks that are not in the transcript. "
        f"Write everything in {lang}.\n"
        "- summary: 2–5 sentences on what the meeting was about and its outcome.\n"
        "- key_points: the main points discussed (max 10, short).\n"
        "- decisions: decisions that were made (may be empty).\n"
        "- action_items: concrete tasks someone committed to. owner = person's name if mentioned, else null; "
        "due = deadline as said in the meeting, else null. Empty list if there are none."
    )


_WORD = re.compile(r"[^\W\d_]+", re.UNICODE)


def is_degenerate(text: str) -> bool:
    """Whisper sometimes 'hears' words in noise or tones: 'פפפפפפ', 'תודה תודה תודה תודה'."""
    letters = [c for c in text if c.isalpha()]
    if len(letters) < 2:
        return True
    if len(letters) >= 4 and len(set(letters)) <= 2:
        return True
    words = _WORD.findall(text.lower())
    if len(words) >= 4:
        top = max(words.count(w) for w in set(words))
        if top / len(words) > 0.6:
            return True
    return False


def clean_segments(segments: list[Segment]) -> list[Segment]:
    return [s for s in segments if not is_degenerate(s.text)]


def has_meaningful_content(segments: list[Segment], min_words: int = 20) -> bool:
    """Do not ask the LLM to summarize (and possibly invent) a meeting with almost no speech."""
    return sum(len(_WORD.findall(s.text)) for s in segments) >= min_words


def format_transcript(segments: list[Segment]) -> str:
    def ts(sec: float) -> str:
        m, s = divmod(int(sec), 60)
        h, m = divmod(m, 60)
        return f"{h:d}:{m:02d}:{s:02d}" if h else f"{m:02d}:{s:02d}"

    return "\n".join(f"[{ts(s.start)}] {s.text}" for s in segments)


def chunk_text(text: str, max_chars: int) -> list[str]:
    """Splits on line boundaries into chunks of at most max_chars (a single long line is hard-split)."""
    chunks: list[str] = []
    cur = ""
    for line in text.splitlines(keepends=True):
        while len(line) > max_chars:
            if cur:
                chunks.append(cur)
                cur = ""
            chunks.append(line[:max_chars])
            line = line[max_chars:]
        if len(cur) + len(line) > max_chars and cur:
            chunks.append(cur)
            cur = ""
        cur += line
    if cur.strip():
        chunks.append(cur)
    return chunks


def parse_summary(raw: str) -> dict:
    """Tolerant JSON parsing + normalization (models sometimes wrap JSON in ``` or add text)."""
    text = raw.strip()
    fence = re.search(r"```(?:json)?\s*(\{.*\})\s*```", text, re.S)
    if fence:
        text = fence.group(1)
    elif not text.startswith("{"):
        start, end = text.find("{"), text.rfind("}")
        if start != -1 and end > start:
            text = text[start : end + 1]
    data = json.loads(text)

    def str_list(v) -> list[str]:
        if not isinstance(v, list):
            return []
        return [str(x).strip() for x in v if str(x).strip()]

    items = []
    for it in data.get("action_items") or []:
        if isinstance(it, str):
            it = {"task": it}
        if not isinstance(it, dict) or not str(it.get("task", "")).strip():
            continue
        owner = it.get("owner")
        due = it.get("due")
        items.append(
            {
                "task": str(it["task"]).strip(),
                "owner": str(owner).strip() if owner and str(owner).strip().lower() not in ("null", "none", "") else None,
                "due": str(due).strip() if due and str(due).strip().lower() not in ("null", "none", "") else None,
            }
        )
    return {
        "summary": str(data.get("summary") or "").strip(),
        "key_points": str_list(data.get("key_points")),
        "decisions": str_list(data.get("decisions")),
        "action_items": items,
    }


def summarize(llm: LLMProvider, segments: list[Segment], language: str | None, max_chars: int) -> dict:
    transcript = format_transcript(segments)
    if not transcript.strip():
        return {"summary": "", "key_points": [], "decisions": [], "action_items": []}
    system = system_prompt(language)
    chunks = chunk_text(transcript, max_chars)
    if len(chunks) == 1:
        return parse_summary(llm.complete_json(system, "Transcript:\n" + transcript, SUMMARY_SCHEMA))

    # Long meeting: summarize each part, then merge the partial summaries ("map-reduce")
    partials = []
    for i, chunk in enumerate(chunks, 1):
        part = parse_summary(
            llm.complete_json(system, f"This is part {i} of {len(chunks)} of the transcript:\n{chunk}", SUMMARY_SCHEMA)
        )
        partials.append(part)
    merged_input = json.dumps(partials, ensure_ascii=False, indent=1)
    return parse_summary(
        llm.complete_json(
            system,
            "Below are summaries of consecutive parts of ONE meeting. Merge them into a single summary of the whole "
            "meeting. Remove duplicates, keep every distinct action item.\n" + merged_input,
            SUMMARY_SCHEMA,
        )
    )
