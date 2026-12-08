"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Mic, MicOff, Pencil, Video, VideoOff, X } from "lucide-react";
import type { Participant } from "livekit-client";
import { parseMeta } from "./chat";

type Api = (path: string, body?: unknown) => Promise<{ ok: boolean; data: { error?: string } }>;

export function ParticipantsPanel(props: {
  participants: Participant[];
  localIdentity: string;
  myRole: "host" | "cohost" | "participant";
  waitingRoom: boolean;
  locked?: boolean;
  /** Identities with a raised hand, oldest first */
  hands: string[];
  onLowerHand: (identity: string) => void;
  /** Change a display name; identity is omitted for my own name */
  onRename: (name: string, identity?: string) => Promise<boolean>;
  api: Api;
  onClose: () => void;
  onError: (msg: string) => void;
}) {
  const t = useTranslations("room");
  const th = useTranslations("host");
  const tc = useTranslations("chat");
  const isMod = props.myRole === "host" || props.myRole === "cohost";
  const [editing, setEditing] = useState<string | null>(null);
  const [newName, setNewName] = useState("");

  async function act(body: unknown) {
    const r = await props.api("moderate", body);
    if (!r.ok) props.onError(th("actionFailed"));
  }

  return (
    <aside className="flex h-full w-full flex-col bg-white text-slate-900 sm:w-80" data-testid="people-panel">
      <div className="flex items-center justify-between border-b p-3">
        <h2 className="font-semibold">{t("participants", { count: props.participants.length })}</h2>
        <button onClick={props.onClose} aria-label={tc("close")} className="rounded p-1 hover:bg-slate-100">
          <X size={18} />
        </button>
      </div>
      {isMod && (
        <div className="flex flex-wrap items-center gap-2 border-b p-3 text-sm">
          <button className="btn-secondary px-3 py-1 text-sm" onClick={() => act({ action: "mute_all" })} data-testid="mute-all">
            {th("muteAll")}
          </button>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={props.waitingRoom}
              onChange={(e) => act({ action: "set_waiting_room", enabled: e.target.checked })}
              data-testid="waiting-room-toggle"
            />
            {th("waitingRoom")}
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={!!props.locked}
              onChange={(e) => act({ action: "set_locked", enabled: e.target.checked })}
              data-testid="lock-toggle"
            />
            {th("lockMeeting")}
          </label>
        </div>
      )}
      <ul className="flex-1 divide-y overflow-y-auto">
        {[...props.participants]
          .sort((a, b) => {
            const ia = props.hands.indexOf(a.identity);
            const ib = props.hands.indexOf(b.identity);
            return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib);
          })
          .map((p) => {
          const { role } = parseMeta(p.metadata);
          const isMe = p.identity === props.localIdentity;
          return (
            <li key={p.identity} className="p-3 text-sm" data-testid="participant-row" data-name={p.name}>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  {props.hands.includes(p.identity) && (
                    <span className="me-1" data-testid="hand-raised" aria-label={t("raiseHand")}>
                      ✋
                    </span>
                  )}
                  {editing === p.identity ? (
                    <form
                      className="mt-1 flex gap-1"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const n = newName.trim();
                        if (!n) return;
                        if (await props.onRename(n, isMe ? undefined : p.identity)) setEditing(null);
                      }}
                    >
                      <input
                        className="input py-1"
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        maxLength={60}
                        autoFocus
                        aria-label={t("newName")}
                        data-testid="rename-input"
                      />
                      <button className="btn-primary px-2 py-1 text-xs" type="submit" data-testid="rename-save">
                        {t("save")}
                      </button>
                      <button className="btn-secondary px-2 py-1 text-xs" type="button" onClick={() => setEditing(null)}>
                        {t("cancel")}
                      </button>
                    </form>
                  ) : (
                    <>
                      <span className="truncate font-medium">{p.name || p.identity}</span>{" "}
                      {isMe && <span className="text-slate-500">{t("you")}</span>}
                      {(isMe || (isMod && role !== "host")) && (
                        <button
                          className="ms-1 inline-flex rounded p-0.5 align-middle text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          onClick={() => {
                            setNewName(p.name || "");
                            setEditing(p.identity);
                          }}
                          aria-label={t("rename")}
                          title={t("rename")}
                          data-testid={isMe ? "rename-me" : "rename-other"}
                        >
                          <Pencil size={12} />
                        </button>
                      )}
                    </>
                  )}
                  {role !== "participant" && (
                    <span className="ms-2 rounded bg-brand/10 px-1.5 py-0.5 text-xs text-brand" data-testid="role-badge">
                      {t(role)}
                    </span>
                  )}
                </div>
                <div className="flex shrink-0 gap-1 text-slate-500">
                  {p.isMicrophoneEnabled ? <Mic size={16} /> : <MicOff size={16} className="text-red-600" />}
                  {p.isCameraEnabled ? <Video size={16} /> : <VideoOff size={16} className="text-red-600" />}
                </div>
              </div>
              {isMod && !isMe && props.hands.includes(p.identity) && (
                <button className="mt-2 rounded border px-2 py-0.5 text-xs hover:bg-slate-100" onClick={() => props.onLowerHand(p.identity)} data-testid="lower-hand">
                  {t("lowerHand")}
                </button>
              )}
              {isMod && !isMe && role !== "host" && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {p.isMicrophoneEnabled && (
                    <button className="rounded border px-2 py-0.5 text-xs hover:bg-slate-100" onClick={() => act({ action: "mute", identity: p.identity })} data-testid="mute-one">
                      {th("mute")}
                    </button>
                  )}
                  {props.myRole === "host" &&
                    (role === "cohost" ? (
                      <button className="rounded border px-2 py-0.5 text-xs hover:bg-slate-100" onClick={() => act({ action: "remove_cohost", identity: p.identity })}>
                        {th("removeCohost")}
                      </button>
                    ) : (
                      <button className="rounded border px-2 py-0.5 text-xs hover:bg-slate-100" onClick={() => act({ action: "make_cohost", identity: p.identity })} data-testid="make-cohost">
                        {th("makeCohost")}
                      </button>
                    ))}
                  {!(props.myRole === "cohost" && role === "cohost") && (
                    <button
                      className="rounded border border-red-300 px-2 py-0.5 text-xs text-red-700 hover:bg-red-50"
                      onClick={() => confirm(th("removeConfirm", { name: p.name || p.identity })) && act({ action: "remove", identity: p.identity })}
                      data-testid="remove-participant"
                    >
                      {th("remove")}
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
