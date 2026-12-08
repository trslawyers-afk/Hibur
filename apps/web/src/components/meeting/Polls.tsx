"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useConnectionState, useLocalParticipant, useParticipants, useRoomContext } from "@livekit/components-react";
import { ConnectionState } from "livekit-client";
import { Plus, X } from "lucide-react";
import { TOPIC, isModParticipant, isStateKeeper, useBus, useSend } from "./bus";
import { cleanPollInput, endPoll, MAX_OPTIONS, parsePolls, type Poll, type PollMessage, startPoll, tally, vote } from "./poll-model";

/** Poll state for the whole meeting (kept while the panel is closed) */
export function usePolls(onNewPoll: () => void) {
  const room = useRoomContext();
  const { localParticipant } = useLocalParticipant();
  const participants = useParticipants();
  const connection = useConnectionState();
  const send = useSend(TOPIC.poll);
  const [polls, setPolls] = useState<Poll[]>([]);
  const [unseen, setUnseen] = useState(0);
  const pollsRef = useRef(polls);
  pollsRef.current = polls;
  const participantsRef = useRef(participants);
  participantsRef.current = participants;
  const synced = useRef(false);
  const newPoll = useRef(onNewPoll);
  newPoll.current = onNewPoll;

  useBus<PollMessage>(TOPIC.poll, (msg, from) => {
    switch (msg.t) {
      case "start":
        if (!isModParticipant(from)) return;
        setPolls((p) => startPoll(p, msg));
        setUnseen((n) => n + 1);
        newPoll.current();
        break;
      case "vote":
        setPolls((p) => vote(p, from.identity, msg.id, msg.o));
        break;
      case "end":
        if (isModParticipant(from)) setPolls((p) => endPoll(p, msg.id));
        break;
      case "req":
        if (isStateKeeper(localParticipant, participantsRef.current, from.identity) && pollsRef.current.length > 0) {
          void send({ t: "state", polls: pollsRef.current }, { to: [from.identity] });
        }
        break;
      case "state": {
        if (synced.current) return;
        const parsed = parsePolls(msg.polls);
        if (!parsed) return;
        synced.current = true;
        setPolls(parsed);
        if (parsed.some((p) => p.open)) setUnseen(parsed.filter((p) => p.open).length);
        break;
      }
    }
  });

  useEffect(() => {
    if (connection === ConnectionState.Connected && room.remoteParticipants.size > 0) void send({ t: "req" });
  }, [connection, room, send]);

  const isMod = isModParticipant(localParticipant);

  const create = useCallback(
    (question: string, options: string[]) => {
      const clean = cleanPollInput(question, options);
      if (!clean || !isMod) return false;
      const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      setPolls((p) => startPoll(p, { id, ...clean }));
      void send({ t: "start", id, ...clean });
      return true;
    },
    [isMod, send],
  );

  const cast = useCallback(
    (id: string, option: number) => {
      setPolls((p) => vote(p, localParticipant.identity, id, option));
      void send({ t: "vote", id, o: option });
    },
    [localParticipant, send],
  );

  const end = useCallback(
    (id: string) => {
      setPolls((p) => endPoll(p, id));
      void send({ t: "end", id });
    },
    [send],
  );

  return { polls, unseen, markSeen: () => setUnseen(0), create, cast, end, isMod, identity: localParticipant.identity };
}

export function PollsPanel({ state, onClose }: { state: ReturnType<typeof usePolls>; onClose: () => void }) {
  const t = useTranslations("polls");
  const tc = useTranslations("chat");
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    state.markSeen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.polls.length]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (state.create(question, options)) {
      setQuestion("");
      setOptions(["", ""]);
      setCreating(false);
    }
  }

  return (
    <aside className="flex h-full w-full flex-col bg-white text-slate-900 sm:w-80" data-testid="polls-panel">
      <div className="flex items-center justify-between border-b p-3">
        <h2 className="font-semibold">{t("title")}</h2>
        <button onClick={onClose} aria-label={tc("close")} className="rounded p-1 hover:bg-slate-100">
          <X size={18} />
        </button>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-3 text-sm">
        {state.isMod &&
          (creating ? (
            <form onSubmit={submit} className="space-y-2 rounded-xl border p-3">
              <input
                className="input"
                placeholder={t("question")}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                maxLength={200}
                required
                data-testid="poll-question"
              />
              {options.map((o, i) => (
                <input
                  key={i}
                  className="input"
                  placeholder={t("option", { n: i + 1 })}
                  value={o}
                  maxLength={80}
                  onChange={(e) => setOptions((list) => list.map((x, j) => (j === i ? e.target.value : x)))}
                  data-testid="poll-option"
                />
              ))}
              {options.length < MAX_OPTIONS && (
                <button type="button" className="text-brand underline" onClick={() => setOptions((l) => [...l, ""])}>
                  {t("addOption")}
                </button>
              )}
              <div className="flex gap-2">
                <button type="submit" className="btn-primary flex-1" data-testid="poll-start">
                  {t("start")}
                </button>
                <button type="button" className="btn-secondary" onClick={() => setCreating(false)}>
                  {t("cancel")}
                </button>
              </div>
            </form>
          ) : (
            <button type="button" className="btn-primary w-full" onClick={() => setCreating(true)} data-testid="poll-new">
              <Plus size={18} />
              {t("new")}
            </button>
          ))}

        {state.polls.length === 0 && !creating && <p className="text-slate-500">{state.isMod ? t("emptyHost") : t("empty")}</p>}

        {[...state.polls].reverse().map((p) => {
          const { counts, total } = tally(p);
          const mine = p.votes[state.identity];
          const showResults = state.isMod || !p.open || mine !== undefined;
          return (
            <div key={p.id} className="rounded-xl border p-3" data-testid="poll">
              <div className="mb-2 flex items-start justify-between gap-2">
                <p className="font-medium">{p.question}</p>
                <span className={`shrink-0 rounded px-1.5 py-0.5 text-xs ${p.open ? "bg-green-100 text-green-800" : "bg-slate-100 text-slate-600"}`}>
                  {p.open ? t("open") : t("closed")}
                </span>
              </div>
              <ul className="space-y-1.5">
                {p.options.map((o, i) => {
                  const pct = total ? Math.round((counts[i] / total) * 100) : 0;
                  return (
                    <li key={i}>
                      <button
                        type="button"
                        disabled={!p.open}
                        onClick={() => state.cast(p.id, i)}
                        className={`relative w-full overflow-hidden rounded-lg border px-3 py-2 text-start ${mine === i ? "border-brand" : "border-slate-200"} ${p.open ? "hover:bg-slate-50" : ""}`}
                        data-testid="poll-choice"
                      >
                        {showResults && <span className="absolute inset-y-0 start-0 bg-brand/15" style={{ width: `${pct}%` }} />}
                        <span className="relative flex justify-between gap-2">
                          <span>
                            {mine === i && "✓ "}
                            {o}
                          </span>
                          {showResults && (
                            <span className="text-slate-500" data-testid="poll-count">
                              {counts[i]} ({pct}%)
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                <span>{t("votes", { count: total })}</span>
                {state.isMod && p.open && (
                  <button type="button" className="text-red-700 underline" onClick={() => state.end(p.id)} data-testid="poll-end">
                    {t("end")}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
