"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useConnectionState, useLocalParticipant, useParticipants, useRoomContext } from "@livekit/components-react";
import { ConnectionState } from "livekit-client";
import { Check, ThumbsUp, Trash2, X } from "lucide-react";
import { TOPIC, isModParticipant, isStateKeeper, useBus, useSend } from "./bus";
import {
  ask,
  cleanQuestion,
  deleteQuestion,
  markAnswered,
  MAX_QUESTION,
  parseQuestions,
  type QaMessage,
  type Question,
  sortQuestions,
  voteQuestion,
} from "./qa-model";

/** Q&A state for the whole meeting (kept while the panel is closed) */
export function useQA() {
  const room = useRoomContext();
  const { localParticipant } = useLocalParticipant();
  const participants = useParticipants();
  const connection = useConnectionState();
  const send = useSend(TOPIC.qa);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [unseen, setUnseen] = useState(0);
  const qRef = useRef(questions);
  qRef.current = questions;
  const participantsRef = useRef(participants);
  participantsRef.current = participants;
  const synced = useRef(false);
  const me = localParticipant.identity;
  const isMod = isModParticipant(localParticipant);

  useBus<QaMessage>(TOPIC.qa, (msg, from) => {
    switch (msg.t) {
      case "ask":
        setQuestions((q) => ask(q, from.identity, from.name || from.identity, msg));
        setUnseen((n) => n + 1);
        break;
      case "vote":
        setQuestions((q) => voteQuestion(q, from.identity, msg.id, !!msg.on));
        break;
      case "answered":
        if (isModParticipant(from)) setQuestions((q) => markAnswered(q, msg.id, !!msg.on));
        break;
      case "del":
        setQuestions((q) => deleteQuestion(q, msg.id, from.identity, isModParticipant(from)));
        break;
      case "req":
        // Questions can be many, so they go in a text stream rather than one data message
        if (isStateKeeper(localParticipant, participantsRef.current, from.identity) && qRef.current.length > 0) {
          void localParticipant.sendText(JSON.stringify(qRef.current), { topic: TOPIC.qaSync, destinationIdentities: [from.identity] });
        }
        break;
    }
  });

  useEffect(() => {
    room.registerTextStreamHandler(TOPIC.qaSync, async (reader) => {
      const text = await reader.readAll();
      if (synced.current) return;
      try {
        const parsed = parseQuestions(JSON.parse(text));
        if (!parsed) return;
        synced.current = true;
        setQuestions(parsed);
      } catch {
        /* ignore */
      }
    });
    return () => room.unregisterTextStreamHandler(TOPIC.qaSync);
  }, [room]);

  useEffect(() => {
    if (connection === ConnectionState.Connected && room.remoteParticipants.size > 0) void send({ t: "req" });
  }, [connection, room, send]);

  const submit = useCallback(
    (text: string) => {
      const x = cleanQuestion(text);
      if (!x) return false;
      const id = `${me}:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const at = Date.now();
      setQuestions((q) => ask(q, me, localParticipant.name || me, { id, x, at }));
      void send({ t: "ask", id, x, at });
      return true;
    },
    [me, localParticipant, send],
  );

  const vote = useCallback(
    (id: string, on: boolean) => {
      setQuestions((q) => voteQuestion(q, me, id, on));
      void send({ t: "vote", id, on });
    },
    [me, send],
  );

  const answered = useCallback(
    (id: string, on: boolean) => {
      setQuestions((q) => markAnswered(q, id, on));
      void send({ t: "answered", id, on });
    },
    [send],
  );

  const remove = useCallback(
    (id: string) => {
      setQuestions((q) => deleteQuestion(q, id, me, isMod));
      void send({ t: "del", id });
    },
    [me, isMod, send],
  );

  return { questions, unseen, markSeen: () => setUnseen(0), submit, vote, answered, remove, isMod, me };
}

export function QAPanel({ state, onClose }: { state: ReturnType<typeof useQA>; onClose: () => void }) {
  const t = useTranslations("qa");
  const tc = useTranslations("chat");
  const [text, setText] = useState("");

  useEffect(() => {
    state.markSeen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.questions.length]);

  const sorted = sortQuestions(state.questions);

  return (
    <aside className="flex h-full w-full flex-col bg-white text-slate-900 sm:w-80" data-testid="qa-panel">
      <div className="flex items-center justify-between border-b p-3">
        <h2 className="font-semibold">{t("title")}</h2>
        <button onClick={onClose} aria-label={tc("close")} className="rounded p-1 hover:bg-slate-100">
          <X size={18} />
        </button>
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto p-3 text-sm">
        {sorted.length === 0 && <p className="text-slate-500">{t("empty")}</p>}
        {sorted.map((q) => {
          const voted = q.votes.includes(state.me);
          return (
            <div key={q.id} className={`rounded-xl border p-3 ${q.answered ? "bg-slate-50 opacity-70" : ""}`} data-testid="question">
              <div className="mb-1 flex items-center justify-between gap-2 text-xs text-slate-500">
                <span className="truncate">{q.name}</span>
                {q.answered && <span className="rounded bg-green-100 px-1.5 text-green-800">{t("answered")}</span>}
              </div>
              <p dir="auto" className="whitespace-pre-wrap break-words" data-testid="question-text">
                {q.text}
              </p>
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${voted ? "border-brand bg-brand/10 text-brand" : "hover:bg-slate-100"}`}
                  onClick={() => state.vote(q.id, !voted)}
                  aria-pressed={voted}
                  aria-label={t("upvote")}
                  data-testid="question-vote"
                >
                  <ThumbsUp size={12} />
                  <span data-testid="question-votes">{q.votes.length}</span>
                </button>
                <span className="flex-1" />
                {state.isMod && (
                  <button
                    type="button"
                    className="flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-green-700 hover:bg-green-50"
                    onClick={() => state.answered(q.id, !q.answered)}
                    data-testid="question-answered"
                  >
                    <Check size={12} />
                    {q.answered ? t("reopen") : t("markAnswered")}
                  </button>
                )}
                {(state.isMod || q.author === state.me) && (
                  <button
                    type="button"
                    className="rounded p-1 text-red-700 hover:bg-red-50"
                    onClick={() => state.remove(q.id)}
                    aria-label={t("delete")}
                    data-testid="question-delete"
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <form
        className="flex gap-2 border-t p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (state.submit(text)) setText("");
        }}
      >
        <input
          className="input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t("placeholder")}
          maxLength={MAX_QUESTION}
          dir="auto"
          data-testid="question-input"
        />
        <button className="btn-primary" type="submit" data-testid="question-send">
          {t("send")}
        </button>
      </form>
    </aside>
  );
}
