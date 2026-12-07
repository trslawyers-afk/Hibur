import json

from worker.summarize import chunk_text, format_transcript, parse_summary, summarize
from worker.transcription import Segment


def test_parse_summary_plain_and_fenced():
    raw = '{"summary": "סוכם", "key_points": ["א", " "], "decisions": [], "action_items": [{"task": "לשלוח הצעה", "owner": "דנה", "due": "null"}]}'
    for text in (raw, f"Here you go:\n```json\n{raw}\n```"):
        s = parse_summary(text)
        assert s["summary"] == "סוכם"
        assert s["key_points"] == ["א"]
        assert s["action_items"] == [{"task": "לשלוח הצעה", "owner": "דנה", "due": None}]


def test_parse_summary_tolerates_missing_fields_and_string_items():
    s = parse_summary('{"summary": "x", "action_items": ["call the client", {"owner": "no task"}]}')
    assert s["key_points"] == [] and s["decisions"] == []
    assert s["action_items"] == [{"task": "call the client", "owner": None, "due": None}]


def test_chunk_text_respects_limit_and_keeps_content():
    text = "\n".join(f"[00:{i:02d}] שורה מספר {i}" for i in range(200))
    chunks = chunk_text(text, 500)
    assert all(len(c) <= 500 for c in chunks)
    assert "".join(chunks) == text
    assert chunk_text("x" * 1200, 500) == ["x" * 500, "x" * 500, "x" * 200]


def test_format_transcript_timestamps():
    out = format_transcript([Segment(5, 7, "שלום"), Segment(3725, 3730, "סוף")])
    assert out == "[00:05] שלום\n[1:02:05] סוף"


class FakeLLM:
    model = "fake"

    def __init__(self):
        self.calls = []

    def complete_json(self, system, user, schema):
        self.calls.append(user)
        return json.dumps({"summary": f"part{len(self.calls)}", "key_points": [], "decisions": [], "action_items": [{"task": f"t{len(self.calls)}", "owner": None, "due": None}]})


def test_summarize_short_uses_one_call_and_hebrew_prompt():
    llm = FakeLLM()
    s = summarize(llm, [Segment(0, 1, "שלום לכולם")], "he", 6000)
    assert len(llm.calls) == 1 and s["summary"] == "part1"


def test_summarize_long_meeting_map_reduce():
    llm = FakeLLM()
    segs = [Segment(i, i + 1, "מילה " * 30) for i in range(100)]
    s = summarize(llm, segs, "he", 1000)
    assert len(llm.calls) > 2  # parts + merge
    assert "Merge them" in llm.calls[-1]
    assert s["summary"] == f"part{len(llm.calls)}"


def test_summarize_empty_transcript_skips_llm():
    llm = FakeLLM()
    assert summarize(llm, [], "he", 1000)["summary"] == ""
    assert llm.calls == []


def test_noise_segments_are_dropped_and_not_summarized():
    from worker.summarize import clean_segments, has_meaningful_content, is_degenerate
    from worker.transcription import Segment

    assert is_degenerate("פפפפפפפפפפ")
    assert is_degenerate("תודה תודה תודה תודה תודה")
    assert is_degenerate(" . ")
    assert not is_degenerate("דנה תשלח את הדוח עד יום חמישי")
    segs = [Segment(0, 1, "פפפפפפ"), Segment(1, 3, "שלום לכולם"), Segment(3, 4, "...")]
    kept = clean_segments(segs)
    assert [s.text for s in kept] == ["שלום לכולם"]
    assert not has_meaningful_content(kept)
    assert has_meaningful_content([Segment(0, 5, "דנה תשלח את הדוח עד יום חמישי ")] * 4)
