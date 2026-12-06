"use client";

import { useTranslations } from "next-intl";
import { Mic, MicOff, Video, VideoOff, X } from "lucide-react";
import type { Participant } from "livekit-client";
import { parseMeta } from "./chat";

export function ParticipantsPanel(props: { participants: Participant[]; localIdentity: string; onClose: () => void }) {
  const t = useTranslations("room");
  const tc = useTranslations("chat");
  return (
    <aside className="flex h-full w-full flex-col bg-white text-slate-900 sm:w-80" data-testid="people-panel">
      <div className="flex items-center justify-between border-b p-3">
        <h2 className="font-semibold">{t("participants", { count: props.participants.length })}</h2>
        <button onClick={props.onClose} aria-label={tc("close")} className="rounded p-1 hover:bg-slate-100">
          <X size={18} />
        </button>
      </div>
      <ul className="flex-1 divide-y overflow-y-auto">
        {props.participants.map((p) => {
          const { role } = parseMeta(p.metadata);
          return (
            <li key={p.identity} className="flex items-center justify-between gap-2 p-3 text-sm" data-testid="participant-row">
              <div className="min-w-0">
                <span className="truncate font-medium">{p.name || p.identity}</span>{" "}
                {p.identity === props.localIdentity && <span className="text-slate-500">{t("you")}</span>}
                {role !== "participant" && (
                  <span className="ms-2 rounded bg-brand/10 px-1.5 py-0.5 text-xs text-brand">{t(role)}</span>
                )}
              </div>
              <div className="flex shrink-0 gap-1 text-slate-500">
                {p.isMicrophoneEnabled ? <Mic size={16} /> : <MicOff size={16} className="text-red-600" />}
                {p.isCameraEnabled ? <Video size={16} /> : <VideoOff size={16} className="text-red-600" />}
              </div>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
