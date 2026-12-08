"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { Participant } from "livekit-client";
import { X } from "lucide-react";
import { autoAssign, makeRooms, MAX_BREAKOUT_ROOMS, type BreakoutState } from "@/lib/breakout";
import type { JoinInfo } from "./MeetingClient";
import type { RoomMetaClient } from "./hooks";
import { Dialog } from "./Dialog";

type Api = (path: string, body?: unknown) => Promise<{ ok: boolean; status: number; data: Record<string, unknown> }>;

/**
 * Moves me between the main room and breakout rooms.
 * - Main room: when the host opens the rooms, I am invited to mine (and moved automatically after a few seconds).
 * - Breakout room: when the host closes the rooms, I go back to the main room.
 */
export function useBreakoutMoves(opts: {
  meta: RoomMetaClient;
  identity: string;
  isMod: boolean;
  api: Api;
  onSwitch: (info: JoinInfo) => void;
  onError: (msg: string) => void;
  onEnded: () => void;
}) {
  const t = useTranslations("breakout");
  const { meta, identity, isMod, api } = opts;
  const inBreakout = !!meta.breakoutOf;
  const b = meta.breakout;
  const myRoom = !inBreakout && b?.active ? b.rooms.find((r) => r.id === b.assign[identity]) : undefined;
  const [invite, setInvite] = useState<{ id: string; name: string } | null>(null);
  const [countdown, setCountdown] = useState(10);
  const moving = useRef(false);
  const dismissed = useRef<string | null>(null);
  const cb = useRef(opts);
  cb.current = opts;

  async function go(body: { action: "join"; roomId?: string | null } | { action: "main" }) {
    if (moving.current) return;
    moving.current = true;
    const r = await api("breakout", body);
    moving.current = false;
    if (r.ok) cb.current.onSwitch(r.data as unknown as JoinInfo);
    else if (r.status === 410) cb.current.onEnded();
    else cb.current.onError(t("moveFailed"));
  }

  // Invitation to my room
  useEffect(() => {
    const key = myRoom ? `${myRoom.id}` : null;
    if (myRoom && dismissed.current !== key) {
      setInvite(myRoom);
      setCountdown(10);
    } else if (!myRoom) {
      setInvite(null);
      dismissed.current = null;
    }
  }, [myRoom?.id, myRoom?.name]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Hosts are not moved automatically: they may want to stay and manage
    if (!invite || isMod) return;
    if (countdown <= 0) {
      setInvite(null);
      void go({ action: "join" });
      return;
    }
    const id = setTimeout(() => setCountdown((c) => c - 1), 1_000);
    return () => clearTimeout(id);
  }, [invite, countdown, isMod]); // eslint-disable-line react-hooks/exhaustive-deps

  // Rooms closed: back to the main room (spread over a few seconds so not everyone reconnects at once)
  useEffect(() => {
    if (!inBreakout || !meta.closing) return;
    const id = setTimeout(() => void go({ action: "main" }), 2_000 + Math.random() * 4_000);
    return () => clearTimeout(id);
  }, [inBreakout, meta.closing]); // eslint-disable-line react-hooks/exhaustive-deps

  const inviteDialog = invite && (
    <Dialog
      title={t("invitedTitle")}
      testId="breakout-invite"
      actions={
        <>
          <button
            className="btn-secondary"
            onClick={() => {
              dismissed.current = invite.id;
              setInvite(null);
            }}
          >
            {t("later")}
          </button>
          <button
            className="btn-primary"
            onClick={() => {
              setInvite(null);
              void go({ action: "join" });
            }}
            data-testid="breakout-join"
          >
            {t("joinNow")}
          </button>
        </>
      }
    >
      {t("invitedText", { name: invite.name })}
      {!isMod && <p className="mt-2 text-slate-500">{t("autoMove", { seconds: countdown })}</p>}
    </Dialog>
  );

  return {
    inBreakout,
    myRoom,
    inviteDialog,
    joinMine: () => go({ action: "join" }),
    joinRoom: (roomId: string) => go({ action: "join", roomId }),
    backToMain: () => go({ action: "main" }),
  };
}

export function BreakoutPanel(props: {
  meta: RoomMetaClient;
  participants: Participant[];
  localIdentity: string;
  isMod: boolean;
  api: Api;
  moves: ReturnType<typeof useBreakoutMoves>;
  onClose: () => void;
  onError: (msg: string) => void;
}) {
  const t = useTranslations("breakout");
  const tc = useTranslations("chat");
  const { meta, api, moves } = props;
  const b: BreakoutState | undefined = meta.breakout;
  const active = !!b?.active;
  const others = useMemo(
    () => props.participants.filter((p) => p.identity !== props.localIdentity),
    [props.participants, props.localIdentity],
  );
  const [count, setCount] = useState(2);
  const rooms = useMemo(() => (active ? b!.rooms : makeRooms(count, (n) => t("roomN", { n }))), [active, b, count, t]);
  const [assign, setAssign] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  // While rooms are open, the server's list is the truth
  const shownAssign = active ? b!.assign : assign;

  async function call(body: unknown) {
    setBusy(true);
    const r = await api("breakout", body);
    setBusy(false);
    if (!r.ok) props.onError(t("actionFailed"));
    return r.ok;
  }

  const header = (
    <div className="flex items-center justify-between border-b p-3">
      <h2 className="font-semibold">{t("title")}</h2>
      <button onClick={props.onClose} aria-label={tc("close")} className="rounded p-1 hover:bg-slate-100">
        <X size={18} />
      </button>
    </div>
  );

  // Inside a breakout room
  if (moves.inBreakout) {
    return (
      <aside className="flex h-full w-full flex-col bg-white text-slate-900 sm:w-80" data-testid="breakout-panel">
        {header}
        <div className="space-y-3 p-3 text-sm">
          <p>{t("youAreIn", { name: meta.breakoutName ?? "" })}</p>
          <button className="btn-primary w-full" onClick={moves.backToMain} data-testid="breakout-back">
            {t("backToMain")}
          </button>
          {props.isMod && (
            <button className="btn-secondary w-full" disabled={busy} onClick={() => call({ action: "close" })} data-testid="breakout-close">
              {t("closeAll")}
            </button>
          )}
        </div>
      </aside>
    );
  }

  return (
    <aside className="flex h-full w-full flex-col bg-white text-slate-900 sm:w-80" data-testid="breakout-panel">
      {header}
      <div className="flex-1 space-y-3 overflow-y-auto p-3 text-sm">
        {!props.isMod ? (
          moves.myRoom ? (
            <>
              <p>{t("assignedTo", { name: moves.myRoom.name })}</p>
              <button className="btn-primary w-full" onClick={moves.joinMine}>
                {t("joinNow")}
              </button>
            </>
          ) : (
            <p className="text-slate-500">{active ? t("notAssigned") : t("noneOpen")}</p>
          )
        ) : (
          <>
            {!active && (
              <div className="flex items-center gap-2">
                <label htmlFor="br-count">{t("howMany")}</label>
                <select
                  id="br-count"
                  className="input w-20"
                  value={count}
                  onChange={(e) => {
                    setCount(Number(e.target.value));
                    setAssign({});
                  }}
                  data-testid="breakout-count"
                >
                  {Array.from({ length: MAX_BREAKOUT_ROOMS }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
                <button
                  className="btn-secondary px-3 py-1 text-sm"
                  onClick={() => setAssign(autoAssign(others.map((p) => p.identity), rooms))}
                  data-testid="breakout-auto"
                >
                  {t("auto")}
                </button>
              </div>
            )}

            {others.length === 0 && <p className="text-slate-500">{t("nobody")}</p>}
            <ul className="divide-y rounded-lg border">
              {others.map((p) => (
                <li key={p.identity} className="flex items-center justify-between gap-2 p-2" data-testid="breakout-person">
                  <span className="truncate">{p.name || p.identity}</span>
                  <select
                    className="rounded border px-1 py-0.5 text-xs"
                    value={shownAssign[p.identity] ?? ""}
                    disabled={busy}
                    onChange={(e) => {
                      const roomId = e.target.value || null;
                      if (active) void call({ action: "assign", identity: p.identity, roomId });
                      else
                        setAssign((a) => {
                          const next = { ...a };
                          if (roomId) next[p.identity] = roomId;
                          else delete next[p.identity];
                          return next;
                        });
                    }}
                    data-testid="breakout-assign"
                  >
                    <option value="">{t("mainRoom")}</option>
                    {rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </li>
              ))}
            </ul>

            {!active ? (
              <button
                className="btn-primary w-full"
                disabled={busy || Object.keys(assign).length === 0}
                onClick={() => call({ action: "open", rooms, assign })}
                data-testid="breakout-open"
              >
                {t("open")}
              </button>
            ) : (
              <>
                <h3 className="font-medium">{t("rooms")}</h3>
                <ul className="space-y-1">
                  {rooms.map((r) => (
                    <li key={r.id} className="flex items-center justify-between rounded-lg bg-slate-50 p-2">
                      <span>
                        {r.name}{" "}
                        <span className="text-slate-500">({Object.values(shownAssign).filter((x) => x === r.id).length})</span>
                      </span>
                      <button className="text-brand underline" onClick={() => moves.joinRoom(r.id)} data-testid="breakout-visit">
                        {t("visit")}
                      </button>
                    </li>
                  ))}
                </ul>
                <button className="btn bg-red-600 w-full text-white hover:bg-red-500" disabled={busy} onClick={() => call({ action: "close" })} data-testid="breakout-close">
                  {t("closeAll")}
                </button>
              </>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
