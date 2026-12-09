"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  RoomAudioRenderer,
  StartAudio,
  useConnectionState,
  useLocalParticipant,
  useParticipants,
  useRoomContext,
  useTracks,
} from "@livekit/components-react";
import { ConnectionState, Track, type ByteStreamReader } from "livekit-client";
import { meetingSettings } from "@hibur/config";
import { Stage, type LayoutMode } from "./Stage";
import { ControlBar, MoreIcons, type PanelKind } from "./ControlBar";
import { ReactionOverlay, useRaisedHands, useReactions } from "./Reactions";
import { BackgroundPanel, useBackgroundEffect } from "./Backgrounds";
import { useWhiteboard, WhiteboardView } from "./Whiteboard";
import { PollsPanel, usePolls } from "./Polls";
import { CaptionsOverlay, useCaptions } from "./Captions";
import { BreakoutPanel, useBreakoutMoves } from "./Breakouts";
import { QAPanel, useQA } from "./QA";
import { TimerBadge, TimerDialog } from "./Timer";
import { useNoiseFilter } from "./NoiseFilter";
import { FloatingView, useFloatingWindow, useVideoFloat, videoPipSupported } from "./FloatingWindow";
import { canShareScreen } from "@/lib/livekit-url";
import { BrandLogo } from "./branding-context";
import { ChatPanel } from "./ChatPanel";
import { ParticipantsPanel } from "./ParticipantsPanel";
import {
  CHAT_TOPIC,
  FILE_TOPIC,
  fileBlob,
  MAX_FILE_BYTES,
  minutesLeft,
  PRIVATE_FILE_TOPIC,
  safeFileName,
  sanitizeChatText,
  type ChatMessage,
} from "./chat";
import type { JoinInfo } from "./MeetingClient";
import { CopyLinkButton } from "@/components/ui/CopyLinkButton";
import { useMeetingApi, useMyRole, useRoomMeta } from "./hooks";
import { WaitingRoomNotice } from "./WaitingRoomNotice";
import { RecordingConsent } from "./RecordingConsent";
import { Dialog } from "./Dialog";
import { CAPTION_LANGUAGES } from "@/lib/languages";
import { localRecordingSupported, saveRecording, useLocalRecorder, usesDrawnRecording } from "./LocalRecorder";

export function RoomView({
  meetingId,
  info,
  onSwitch,
  onEnded,
}: {
  meetingId: string;
  info: JoinInfo;
  /** Move to another room of this meeting (breakout rooms) */
  onSwitch: (info: JoinInfo, media: { audio: boolean; video: boolean }) => void;
  onEnded: () => void;
}) {
  const t = useTranslations("room");
  const tf = useTranslations("features");
  const tc = useTranslations("chat");
  const locale = useLocale();
  const room = useRoomContext();
  const { localParticipant, isScreenShareEnabled: sharing } = useLocalParticipant();
  const participants = useParticipants();
  const connection = useConnectionState();
  const [layout, setLayout] = useState<LayoutMode>("gallery");
  const [panel, setPanel] = useState<PanelKind | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [unread, setUnread] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [left, setLeft] = useState<number | null>(minutesLeft(info.endsAt));
  const myRole = useMyRole();
  const isMod = myRole === "host" || myRole === "cohost";
  const meta = useRoomMeta();
  const api = useMeetingApi(meetingId, info.token);
  const tr = useTranslations("recording");
  const [dialog, setDialog] = useState<"record" | "leave" | "captions" | "timer" | "translate" | null>(null);
  const [myRecordingId, setMyRecordingId] = useState<string | null>(null);

  // --- Extra in-meeting features ---
  const { items: reactions, react } = useReactions();
  const hands = useRaisedHands();
  const handRaised = hands.some((p) => p.identity === localParticipant.identity);
  const background = useBackgroundEffect();
  const board = useWhiteboard();
  const polls = usePolls(() => setPanel((p) => (p === null ? "polls" : p)));
  const qa = useQA();
  const noise = useNoiseFilter();
  const [captionsHidden, setCaptionsHidden] = useState(false);
  // While the host saves the transcript, my own final caption lines are sent to the server
  // Phones send short clips of their speech to the server, which turns them into text
  const speechFailures = useRef(0);
  const speechWarned = useRef(false);
  const speechUpload = useCallback(
    async (wav: Blob) => {
      const res = await fetch(`/api/meetings/${meetingId}/speech?lang=${locale === "en" ? "en" : "he"}`, {
        method: "POST",
        headers: { "content-type": "audio/wav", authorization: `Bearer ${info.token}` },
        body: wav,
      });
      if (!res.ok) {
        // Tell me once if my speech keeps failing to turn into text
        speechFailures.current++;
        if (speechFailures.current === 3 && !speechWarned.current) {
          speechWarned.current = true;
          setToast(tf("captionsServerBusy"));
        }
        return "";
      }
      speechFailures.current = 0;
      return ((await res.json()) as { text?: string }).text ?? "";
    },
    [meetingId, info.token, locale, tf],
  );
  // Each participant may read the captions in their own language (remembered on this device)
  const [captionLang, setCaptionLang] = useState("");
  useEffect(() => setCaptionLang(localStorage.getItem("hibur.captionLang") ?? ""), []);
  const translateLine = useCallback(
    async (text: string, to: string) => {
      const res = await fetch(`/api/meetings/${meetingId}/translate`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${info.token}` },
        body: JSON.stringify({ text, to }),
      });
      if (!res.ok) return "";
      return ((await res.json()) as { text?: string }).text ?? "";
    },
    [meetingId, info.token],
  );
  const translation = useMemo(
    () => (info.translation && captionLang ? { to: captionLang, translate: translateLine } : null),
    [info.translation, captionLang, translateLine],
  );
  const captions = useCaptions(
    !!meta.captions,
    locale,
    (text) => {
      if (meta.notesId && !moves.inBreakout) void api("notes", { x: text });
    },
    info.serverCaptions ? speechUpload : null,
    translation,
  );
  const [saveNotes, setSaveNotes] = useState(true);
  const moves = useBreakoutMoves({
    meta,
    identity: localParticipant.identity,
    isMod,
    api,
    onSwitch: (next) =>
      onSwitch(next, { audio: localParticipant.isMicrophoneEnabled, video: localParticipant.isCameraEnabled }),
    onError: setToast,
    onEnded,
  });

  async function toggleHand(identity?: string) {
    const raised = identity ? false : !handRaised;
    const r = await api("hand", identity ? { raised, identity } : { raised });
    if (!r.ok) setToast(tf("actionFailed"));
  }

  async function toggleCaptionsForAll() {
    const r = await api("moderate", {
      action: "set_captions",
      enabled: !meta.captions,
      save: !meta.captions && saveNotes && !moves.inBreakout,
    });
    if (!r.ok) setToast(tf("actionFailed"));
  }

  // No recording storage (free hosted setup): the host's browser records and saves the file
  const localMode = info.recordingAvailable === false;
  const [localOk, setLocalOk] = useState(false);
  const [phoneRec, setPhoneRec] = useState(false);
  useEffect(() => {
    setLocalOk(localRecordingSupported());
    setPhoneRec(usesDrawnRecording());
  }, []);
  const local = useLocalRecorder(info.title, ({ saved, discarded }) => {
    if (discarded) return;
    void api("recording", { action: "stop" });
    if (saved && !usesDrawnRecording()) setToast(tr("localSaved"));
  });

  async function toggleRecording() {
    if (localMode && local.active) {
      local.stop();
      return;
    }
    if (localMode && meta.recording) {
      // Someone else records on their own computer: only they can stop it
      setToast(tr("localOther"));
      return;
    }
    if (meta.recording) {
      const r = await api("recording", { action: "stop" });
      if (!r.ok) setToast(tr("stopFailed"));
      return;
    }
    setDialog("record");
  }

  async function startRecording() {
    setDialog(null);
    if (localMode) {
      // Straight from the click: the browser first asks what to record
      try {
        await local.start();
      } catch {
        setToast(tr("localCancelled"));
        return;
      }
      const r = await api("recording", { action: "start" });
      if (r.ok) setMyRecordingId(r.data.id);
      else {
        local.stop(true);
        setToast(r.status === 402 ? tr("planRequired") : tr("startFailed"));
      }
      return;
    }
    const r = await api("recording", { action: "start" });
    if (r.ok) setMyRecordingId(r.data.id);
    else setToast(r.status === 402 ? tr("planRequired") : tr("startFailed"));
  }

  // --- Floating window (stays over other apps, e.g. while sharing my screen) ---
  // Phones: the browser may ask to float when I leave the app; the meeting's video floats then
  const videoFloatRef = useRef<(() => void) | null>(null);
  const floating = useFloatingWindow(info.title, () => videoFloatRef.current?.());
  const floatAutoOpened = useRef(false);
  const [videoPip, setVideoPip] = useState(false);
  useEffect(() => setVideoPip(videoPipSupported()), []);
  // "Always floating" (computers): the floating window opens at the first click in the meeting and
  // stays over every other app until the meeting ends. On by default in the installed app, which has
  // no tabs (Chrome floats a tab's meeting by itself when switching to another tab).
  const [floatAlways, setFloatAlways] = useState(false);
  useEffect(() => {
    const saved = localStorage.getItem("hibur.floatAlways");
    setFloatAlways(saved ? saved === "1" : window.matchMedia("(display-mode: standalone)").matches);
  }, []);
  const openFloating = floating.open;
  useEffect(() => {
    if (!floatAlways || !floating.supported || floating.win) return;
    const onClick = () => void openFloating().catch(() => undefined);
    document.addEventListener("click", onClick, { capture: true, once: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
  }, [floatAlways, floating.supported, floating.win, openFloating]);

  const shareScreen = useCallback(
    async (enable: boolean) => {
      // Opened first, while the click still counts, so it can float over the app being shared
      let opened = false;
      if (enable && floating.supported && !floating.win) {
        opened = !!(await floating.open().catch(() => null));
        floatAutoOpened.current = opened;
      }
      try {
        await localParticipant.setScreenShareEnabled(enable, { audio: true });
      } catch (e) {
        if (opened) floating.close();
        throw e;
      }
    },
    [floating, localParticipant],
  );

  // When sharing ends (also from the browser's own "Stop sharing" bar), close the window it opened
  const wasSharing = useRef(false);
  const closeFloating = floating.close;
  useEffect(() => {
    if (wasSharing.current && !sharing && floatAutoOpened.current && !floatAlways) {
      floatAutoOpened.current = false;
      closeFloating();
    }
    wasSharing.current = sharing;
  }, [sharing, closeFloating, floatAlways]);

  const cameraTracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }], { onlySubscribed: false });
  const screenTracks = useTracks([{ source: Track.Source.ScreenShare, withPlaceholder: false }], { onlySubscribed: false });
  const videoFloat = useVideoFloat(videoPip && !floating.supported, cameraTracks, localParticipant.identity, localParticipant.name || "");
  const toggleVideoFloat = videoFloat.toggle;
  useEffect(() => {
    videoFloatRef.current = () => void toggleVideoFloat();
  }, [toggleVideoFloat]);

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

  // Incoming files (kept in memory only; links are released when leaving the meeting)
  const fileUrls = useRef<string[]>([]);
  useEffect(() => {
    const handler = (isPrivate: boolean) => async (reader: ByteStreamReader, { identity }: { identity: string }) => {
      if ((reader.info.size ?? 0) > MAX_FILE_BYTES) return;
      const chunks = await reader.readAll();
      const { blob, image } = fileBlob(chunks, reader.info.mimeType);
      if (blob.size > MAX_FILE_BYTES) return;
      const url = URL.createObjectURL(blob);
      fileUrls.current.push(url);
      const sender = room.getParticipantByIdentity(identity);
      const fromName = sender?.name || identity;
      setMessages((m) => [
        ...m,
        {
          id: reader.info.id,
          fromIdentity: identity,
          fromName,
          text: "",
          timestamp: reader.info.timestamp,
          outgoing: false,
          privatePeer: isPrivate ? { identity, name: fromName } : undefined,
          file: { name: safeFileName(reader.info.name), size: blob.size, url, image },
        },
      ]);
      setUnread((u) => u + 1);
    };
    room.registerByteStreamHandler(FILE_TOPIC, handler(false));
    room.registerByteStreamHandler(PRIVATE_FILE_TOPIC, handler(true));
    return () => {
      room.unregisterByteStreamHandler(FILE_TOPIC);
      room.unregisterByteStreamHandler(PRIVATE_FILE_TOPIC);
    };
  }, [room]);
  useEffect(() => () => fileUrls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const [sendingFile, setSendingFile] = useState<number | null>(null);
  const sendFile = useCallback(
    async (file: File, toIdentity: string | null) => {
      if (file.size > MAX_FILE_BYTES) return setToast(tc("fileTooBig"));
      setSendingFile(0);
      try {
        const info = await localParticipant.sendFile(file, {
          topic: toIdentity ? PRIVATE_FILE_TOPIC : FILE_TOPIC,
          destinationIdentities: toIdentity ? [toIdentity] : undefined,
          mimeType: file.type || "application/octet-stream",
          onProgress: (p) => setSendingFile(Math.round(p * 100)),
        });
        const { blob, image } = fileBlob([new Uint8Array(await file.arrayBuffer())], file.type);
        const url = URL.createObjectURL(blob);
        fileUrls.current.push(url);
        const peer = toIdentity ? room.getParticipantByIdentity(toIdentity) : undefined;
        setMessages((m) => [
          ...m,
          {
            id: info.id,
            fromIdentity: localParticipant.identity,
            fromName: localParticipant.name || "",
            text: "",
            timestamp: Date.now(),
            outgoing: true,
            privatePeer: toIdentity ? { identity: toIdentity, name: peer?.name || toIdentity } : undefined,
            file: { name: safeFileName(file.name), size: file.size, url, image },
          },
        ]);
      } catch (e) {
        console.warn("file send failed", e);
        setToast(tc("fileFailed"));
      } finally {
        setSendingFile(null);
      }
    },
    [localParticipant, room, tc],
  );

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
    <div className="flex h-dvh flex-col bg-slate-900 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-white">
      <header className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
        <div className="flex min-w-0 items-center gap-3">
          <BrandLogo className="h-7 max-w-28 shrink-0 rounded bg-white object-contain p-0.5" />
          <h1 className="truncate font-semibold">{info.title}</h1>
          {moves.inBreakout && (
            <button
              className="shrink-0 rounded-full bg-brand px-2 py-0.5 text-xs hover:brightness-110"
              onClick={moves.backToMain}
              data-testid="breakout-back-header"
            >
              {tf("backToMain")}
            </button>
          )}
          {hands.length > 0 && (
            <button
              className="shrink-0 rounded-full bg-amber-400 px-2 py-0.5 text-xs text-black"
              onClick={() => setPanel("people")}
              data-testid="hands-count"
            >
              ✋ {hands.length}
            </button>
          )}
          <TimerBadge raw={meta.timer} canEdit={isMod} onEdit={() => setDialog("timer")} />
          {info.e2eeKey && (
            <span className="shrink-0 rounded-full bg-emerald-700 px-2 py-0.5 text-xs" title={tf("encryptedHint")} data-testid="e2ee-badge">
              🔐 {tf("encrypted")}
            </span>
          )}
          {meta.locked && (
            <span className="shrink-0 rounded-full bg-amber-500 px-2 py-0.5 text-xs text-black" title={tf("lockedHint")} data-testid="locked-badge">
              🔒 {tf("locked")}
            </span>
          )}
          {meta.captions && (
            <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-xs" data-testid="captions-on">
              CC
            </span>
          )}
          {meta.captions && meta.notesId && (
            <span className="shrink-0 rounded-full bg-sky-600 px-2 py-0.5 text-xs" title={tf("notesOnHint")} data-testid="notes-on">
              {tf("notesOn")}
            </span>
          )}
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
        <div
          className="relative min-w-0 flex-1 p-2"
          data-testid="stage"
          // With a picture background, show my own video unmirrored so text in the picture reads correctly
          data-unmirror-self={background.choice.mode === "image" ? "true" : undefined}
          data-noise-filter={noise.active ? "on" : undefined}
        >
          {board.open ? (
            <WhiteboardView board={board} />
          ) : (
            <Stage layout={layout} cameraTracks={cameraTracks} screenTracks={screenTracks} localIdentity={localParticipant.identity} />
          )}
          <ReactionOverlay items={reactions} />
          {!captionsHidden && <CaptionsOverlay lines={captions.lines} />}
          {meta.captions && captions.problem && !captionsHidden && (
            <div className="absolute inset-x-0 bottom-3 mx-auto w-fit rounded-lg bg-black/70 px-3 py-1 text-xs">
              {tf(captions.problem === "blocked" ? "captionsBlocked" : "captionsUnsupported")}
            </div>
          )}
          {isMod && <WaitingRoomNotice api={api} />}
          {toast && (
            <div className="absolute inset-x-0 top-3 mx-auto w-fit rounded-lg bg-red-600 px-3 py-2 text-sm" role="alert" data-testid="toast">
              {toast}
            </div>
          )}
        </div>
        {panel && (
          <div className="fixed inset-0 z-20 sm:static sm:z-auto">
            {panel === "polls" ? (
              <PollsPanel state={polls} onClose={() => setPanel(null)} />
            ) : panel === "qa" ? (
              <QAPanel state={qa} onClose={() => setPanel(null)} />
            ) : panel === "background" ? (
              <BackgroundPanel effect={background} onClose={() => setPanel(null)} />
            ) : panel === "breakout" ? (
              <BreakoutPanel
                meta={meta}
                participants={participants}
                localIdentity={localParticipant.identity}
                isMod={isMod}
                api={api}
                moves={moves}
                onClose={() => setPanel(null)}
                onError={setToast}
              />
            ) : panel === "chat" ? (
              <ChatPanel
                messages={messages}
                participants={participants}
                localIdentity={localParticipant.identity}
                onSend={sendChat}
                onSendFile={sendFile}
                sendingFile={sendingFile}
                onClose={() => setPanel(null)}
              />
            ) : (
              <ParticipantsPanel
                participants={participants}
                localIdentity={localParticipant.identity}
                myRole={myRole}
                waitingRoom={!!meta.waitingRoom}
                locked={!!meta.locked}
                hands={hands.map((p) => p.identity)}
                onRename={async (name, identity) => {
                  const r = await api("rename", identity ? { name, identity } : { name });
                  if (!r.ok) setToast(tf("actionFailed"));
                  else if (!identity) {
                    try {
                      localStorage.setItem("hibur.displayName", name);
                    } catch {
                      /* ignore */
                    }
                  }
                  return r.ok;
                }}
                onLowerHand={(identity) => void toggleHand(identity)}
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
        canRecord={isMod && (!localMode || localOk) && !moves.inBreakout}
        recording={!!meta.recording}
        onRecord={toggleRecording}
        onLeave={() => (myRole === "host" && !moves.inBreakout ? setDialog("leave") : room.disconnect())}
        handRaised={handRaised}
        onHand={() => void toggleHand()}
        onReact={react}
        whiteboardOpen={board.open}
        whiteboardUnseen={board.unseen}
        onWhiteboard={board.toggle}
        pollsUnseen={polls.unseen}
        onShareScreen={shareScreen}
        more={[
          ...(floating.supported || videoPip
            ? [
                {
                  label: floating.win || videoFloat.floating ? tf("floatClose") : tf("floatOpen"),
                  icon: <MoreIcons.PictureInPicture2 size={18} />,
                  onClick: () => {
                    if (floating.supported) {
                      floatAutoOpened.current = false;
                      if (floating.win) floating.close();
                      else void floating.open().catch(() => setToast(tf("floatFailed")));
                    } else {
                      void videoFloat.toggle().then((ok) => !ok && setToast(tf("floatFailed")));
                    }
                  },
                  active: !!floating.win || videoFloat.floating,
                  testId: "more-float",
                },
              ]
            : []),
          ...(floating.supported
            ? [
                {
                  label: tf("floatAlways"),
                  icon: <MoreIcons.Pin size={18} />,
                  onClick: () => {
                    const next = !floatAlways;
                    setFloatAlways(next);
                    localStorage.setItem("hibur.floatAlways", next ? "1" : "0");
                    if (next && !floating.win) void floating.open().catch(() => setToast(tf("floatFailed")));
                  },
                  active: floatAlways,
                  testId: "more-float-always",
                },
              ]
            : []),
          {
            label: tf("qa"),
            icon: <MoreIcons.MessageCircleQuestion size={18} />,
            onClick: () => setPanel("qa"),
            active: panel === "qa",
            badge: panel === "qa" ? 0 : qa.unseen,
            testId: "more-qa",
          },
          ...(isMod
            ? [
                {
                  label: tf("timer"),
                  icon: <MoreIcons.Timer size={18} />,
                  onClick: () => setDialog("timer"),
                  active: !!meta.timer,
                  testId: "more-timer",
                },
              ]
            : []),
          ...(noise.supported
            ? [
                {
                  label: noise.enabled ? tf("noiseOff") : tf("noiseOn"),
                  icon: <MoreIcons.AudioLines size={18} />,
                  onClick: () => noise.setEnabled(!noise.enabled),
                  active: noise.enabled,
                  testId: "more-noise",
                },
              ]
            : []),
          {
            label: tf("background"),
            icon: <MoreIcons.ImageIcon size={18} />,
            onClick: () => setPanel("background"),
            active: background.choice.mode !== "none",
            testId: "more-background",
          },
          ...(isMod
            ? [
                {
                  label: meta.captions ? tf("captionsOffAll") : tf("captionsOnAll"),
                  icon: <MoreIcons.Captions size={18} />,
                  onClick: () => (meta.captions ? void toggleCaptionsForAll() : setDialog("captions")),
                  active: !!meta.captions,
                  testId: "more-captions",
                },
              ]
            : []),
          ...(meta.captions
            ? [
                {
                  label: captionsHidden ? tf("captionsShow") : tf("captionsHide"),
                  icon: <MoreIcons.Captions size={18} />,
                  onClick: () => setCaptionsHidden((v) => !v),
                  testId: "more-captions-view",
                },
                ...(info.translation
                  ? [
                      {
                        label: captionLang ? tf("translateOn", { lang: CAPTION_LANGUAGES[captionLang] ?? captionLang }) : tf("translate"),
                        icon: <MoreIcons.Languages size={18} />,
                        onClick: () => setDialog("translate"),
                        active: !!captionLang,
                        testId: "more-translate",
                      },
                    ]
                  : []),
              ]
            : []),
          ...(isMod || meta.breakout?.active || moves.inBreakout
            ? [
                {
                  label: tf("breakouts"),
                  icon: <MoreIcons.Split size={18} />,
                  onClick: () => setPanel("breakout"),
                  active: !!meta.breakout?.active || moves.inBreakout,
                  testId: "more-breakout",
                },
              ]
            : []),
        ]}
      />
      {moves.inviteDialog}
      {dialog === "timer" && (
        <TimerDialog api={api} running={!!meta.timer} onClose={() => setDialog(null)} onError={setToast} />
      )}
      {dialog === "translate" && (
        <Dialog
          title={tf("translateTitle")}
          testId="translate-dialog"
          actions={
            <button className="btn-primary" onClick={() => setDialog(null)} data-testid="translate-done">
              {tc("close")}
            </button>
          }
        >
          <p className="mb-3">{tf("translateText")}</p>
          <select
            className="input w-full text-slate-900"
            value={captionLang}
            onChange={(e) => {
              setCaptionLang(e.target.value);
              localStorage.setItem("hibur.captionLang", e.target.value);
            }}
            data-testid="translate-lang"
          >
            <option value="">{tf("translateOff")}</option>
            {Object.entries(CAPTION_LANGUAGES).map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
          <p className="mt-3 text-xs text-slate-500">{tf("translatePrivacy")}</p>
        </Dialog>
      )}
      {dialog === "captions" && (
        <Dialog
          title={tf("captionsTitle")}
          testId="captions-dialog"
          actions={
            <>
              <button className="btn-secondary" onClick={() => setDialog(null)}>
                {tr("cancel")}
              </button>
              <button
                className="btn-primary"
                onClick={() => {
                  setDialog(null);
                  void toggleCaptionsForAll();
                }}
                data-testid="captions-confirm"
              >
                {tf("captionsOnAll")}
              </button>
            </>
          }
        >
          {tf("captionsText")}
          {!moves.inBreakout && (
            <label className="mt-3 flex items-start gap-2 text-slate-800">
              <input
                type="checkbox"
                className="mt-1"
                checked={saveNotes}
                onChange={(e) => setSaveNotes(e.target.checked)}
                data-testid="captions-save"
              />
              <span>{tf("saveNotes")}</span>
            </label>
          )}
        </Dialog>
      )}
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
          {localMode ? (phoneRec ? tr("localStartTextPhone") : tr("localStartText")) : tr("startText")}
        </Dialog>
      )}
      {local.ready && (
        <Dialog
          title={tr("localReadyTitle")}
          testId="recording-ready"
          actions={
            <>
              <button className="btn-secondary" onClick={() => window.confirm(tr("localDiscardConfirm")) && local.clearReady()}>
                {tr("localDiscard")}
              </button>
              <button
                className="btn-primary"
                data-testid="recording-save"
                onClick={() => {
                  const file = local.ready!;
                  saveRecording(file)
                    .then(() => {
                      local.clearReady();
                      setToast(tr("localSavedPhone"));
                    })
                    .catch(() => undefined);
                }}
              >
                {tr("localSave")}
              </button>
            </>
          }
        >
          {tr("localReadyText")}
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
      {floating.win && (
        <FloatingView
          win={floating.win}
          cameraTracks={cameraTracks}
          screenTracks={screenTracks}
          canShare={canShareScreen()}
          onShare={shareScreen}
          onError={setToast}
        />
      )}
      <RoomAudioRenderer />
      <StartAudio label={t("enableAudio")} className="fixed bottom-24 start-1/2 z-30 -translate-x-1/2 rounded-lg bg-brand px-4 py-2" />
    </div>
  );
}
