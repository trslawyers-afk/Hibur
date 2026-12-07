"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
  RoomAudioRenderer,
  StartAudio,
  useConnectionState,
  useLocalParticipant,
  useParticipants,
  useRoomContext,
  useTracks,
} from "@livekit/components-react";
import { ConnectionState, Track } from "livekit-client";
import { meetingSettings } from "@hibur/config";
import { Stage, type LayoutMode } from "./Stage";
import { ControlBar } from "./ControlBar";
import { ChatPanel } from "./ChatPanel";
import { ParticipantsPanel } from "./ParticipantsPanel";
import { CHAT_TOPIC, minutesLeft, sanitizeChatText, type ChatMessage } from "./chat";
import type { JoinInfo } from "./MeetingClient";
import { CopyLinkButton } from "@/components/ui/CopyLinkButton";
import { useMeetingApi, useMyRole, useRoomMeta } from "./hooks";
import { WaitingRoomNotice } from "./WaitingRoomNotice";
import { RecordingConsent } from "./RecordingConsent";
import { Dialog } from "./Dialog";

export function RoomView({ meetingId, info }: { meetingId: string; info: JoinInfo }) {
  const t = useTranslations("room");
  const room = useRoomContext();
  const { localParticipant } = useLocalParticipant();
  const participants = useParticipants();
  const connection = useConnectionState();
  const [layout, setLayout] = useState<LayoutMode>("gallery");
  const [panel, setPanel] = useState<"chat" | "people" | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [unread, setUnread] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [left, setLeft] = useState<number | null>(minutesLeft(info.endsAt));
  const myRole = useMyRole();
  const isMod = myRole === "host" || myRole === "cohost";
  const meta = useRoomMeta();
  const api = useMeetingApi(meetingId, info.token);
  const tr = useTranslations("recording");
  const [dialog, setDialog] = useState<"record" | "leave" | null>(null);
  const [myRecordingId, setMyRecordingId] = useState<string | null>(null);

  async function toggleRecording() {
    if (meta.recording) {
      const r = await api("recording", { action: "stop" });
      if (!r.ok) setToast(tr("stopFailed"));
      return;
    }
    setDialog("record");
  }

  async function startRecording() {
    setDialog(null);
    const r = await api("recording", { action: "start" });
    if (r.ok) setMyRecordingId(r.data.id);
    else setToast(r.status === 402 ? tr("planRequired") : tr("startFailed"));
  }

  const cameraTracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }], { onlySubscribed: false });
  const screenTracks = useTracks([{ source: Track.Source.ScreenShare, withPlaceholder: false }], { onlySubscribed: false });

  // Countdown for plan time limit
  useEffect(() => {
    if (!info.endsAt) return;
    const id = setInterval(() => setLeft(minutesLeft(info.endsAt)), 10_000);
    return () => clearInterval(id);
  }, [info.endsAt]);

  // Incoming chat (general + private). Private delivery is enforced by the SFU via destinationIdentities.
  useEffect(() => {
    room.registerTextStreamHandler(CHAT_TOPIC, async (reader, { identity }) => {
      const text = await reader.readAll();
      const sender = room.getParticipantByIdentity(identity);
      const fromName = sender?.name || identity;
      const isPrivate = reader.info.attributes?.private === "1";
      const msg: ChatMessage = {
        id: reader.info.id,
        fromIdentity: identity,
        fromName,
        text,
        timestamp: reader.info.timestamp,
        outgoing: false,
        privatePeer: isPrivate ? { identity, name: fromName } : undefined,
      };
      setMessages((m) => [...m, msg]);
      setUnread((u) => u + 1);
    });
    return () => room.unregisterTextStreamHandler(CHAT_TOPIC);
  }, [room]);

  useEffect(() => {
    if (panel === "chat") setUnread(0);
  }, [panel, messages.length]);

  const sendChat = useCallback(
    async (raw: string, toIdentity: string | null) => {
      const text = sanitizeChatText(raw);
      if (!text) return;
      const info = await localParticipant.sendText(text, {
        topic: CHAT_TOPIC,
        destinationIdentities: toIdentity ? [toIdentity] : undefined,
        attributes: { private: toIdentity ? "1" : "0" },
      });
      const peer = toIdentity ? room.getParticipantByIdentity(toIdentity) : undefined;
      setMessages((m) => [
        ...m,
        {
          id: info.id,
          fromIdentity: localParticipant.identity,
          fromName: localParticipant.name || "",
          text,
          timestamp: Date.now(),
          outgoing: true,
          privatePeer: toIdentity ? { identity: toIdentity, name: peer?.name || toIdentity } : undefined,
        },
      ]);
    },
    [localParticipant, room],
  );

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(id);
  }, [toast]);

  const warn = left !== null && left <= meetingSettings.warnBeforeEndMinutes;

  return (
    <div className="flex h-dvh flex-col bg-slate-900 text-white">
      <header className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
        <div className="flex min-w-0 items-center gap-3">
          <h1 className="truncate font-semibold">{info.title}</h1>
          {meta.recording && (
            <span className="flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-xs" data-testid="recording-indicator">
              <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
              {tr("recordingNow")}
            </span>
          )}
          {left !== null && (
            <span className={`rounded-full px-2 py-0.5 text-xs ${warn ? "bg-amber-500 text-black" : "bg-white/10"}`} data-testid="time-left">
              {t("timeLeft", { minutes: left })}
            </span>
          )}
        </div>
        <CopyLinkButton meetingId={meetingId} label={t("copyInvite")} className="rounded-lg bg-white/10 px-3 py-1 hover:bg-white/20" />
      </header>

      {connection === ConnectionState.Reconnecting && (
        <div className="bg-amber-500 px-3 py-1 text-center text-sm text-black">{t("reconnecting")}</div>
      )}
      {warn && left! > 0 && (
        <div className="bg-amber-500/90 px-3 py-1 text-center text-sm text-black">{t("timeWarning", { minutes: left! })}</div>
      )}

      <div className="flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1 p-2" data-testid="stage">
          <Stage layout={layout} cameraTracks={cameraTracks} screenTracks={screenTracks} localIdentity={localParticipant.identity} />
          {isMod && <WaitingRoomNotice api={api} />}
          {toast && (
            <div className="absolute inset-x-0 top-3 mx-auto w-fit rounded-lg bg-red-600 px-3 py-2 text-sm" role="alert" data-testid="toast">
              {toast}
            </div>
          )}
        </div>
        {panel && (
          <div className="fixed inset-0 z-20 sm:static sm:z-auto">
            {panel === "chat" ? (
              <ChatPanel
                messages={messages}
                participants={participants}
                localIdentity={localParticipant.identity}
                onSend={sendChat}
                onClose={() => setPanel(null)}
              />
            ) : (
              <ParticipantsPanel
                participants={participants}
                localIdentity={localParticipant.identity}
                myRole={myRole}
                waitingRoom={!!meta.waitingRoom}
                api={api}
                onClose={() => setPanel(null)}
                onError={setToast}
              />
            )}
          </div>
        )}
      </div>

      <ControlBar
        layout={layout}
        onLayout={setLayout}
        panel={panel}
        onPanel={setPanel}
        unread={unread}
        participantCount={participants.length}
        onError={setToast}
        canRecord={isMod && info.recordingAvailable !== false}
        recording={!!meta.recording}
        onRecord={toggleRecording}
        onLeave={() => (myRole === "host" ? setDialog("leave") : room.disconnect())}
      />
      <RecordingConsent meta={meta} api={api} autoConsentFor={myRecordingId} />
      {dialog === "record" && (
        <Dialog
          title={tr("startTitle")}
          testId="record-dialog"
          actions={
            <>
              <button className="btn-secondary" onClick={() => setDialog(null)}>
                {tr("cancel")}
              </button>
              <button className="btn-primary" onClick={startRecording} data-testid="record-confirm">
                {tr("start")}
              </button>
            </>
          }
        >
          {tr("startText")}
        </Dialog>
      )}
      {dialog === "leave" && (
        <Dialog
          title={t("leaveTitle")}
          testId="leave-dialog"
          actions={
            <>
              <button className="btn-secondary" onClick={() => setDialog(null)}>
                {tr("cancel")}
              </button>
              <button className="btn-secondary" onClick={() => room.disconnect()} data-testid="leave-only">
                {t("leaveOnly")}
              </button>
              <button
                className="btn bg-red-600 text-white hover:bg-red-500"
                onClick={async () => {
                  await api("moderate", { action: "end_meeting" });
                }}
                data-testid="end-for-all"
              >
                {t("endForAll")}
              </button>
            </>
          }
        >
          {t("leaveText")}
        </Dialog>
      )}
      <RoomAudioRenderer />
      <StartAudio label={t("enableAudio")} className="fixed bottom-24 start-1/2 z-30 -translate-x-1/2 rounded-lg bg-brand px-4 py-2" />
    </div>
  );
}
