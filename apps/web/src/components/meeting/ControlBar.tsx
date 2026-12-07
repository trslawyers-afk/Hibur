"use client";

import { useState } from "react";
import { canShareScreen } from "@/lib/livekit-url";
import { useTranslations } from "next-intl";
import { useLocalParticipant } from "@livekit/components-react";
import {
  Circle,
  LayoutGrid,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  MonitorX,
  UserRound,
  Users,
  Video,
  VideoOff,
} from "lucide-react";
import type { LayoutMode } from "./Stage";

function CtrlButton(props: {
  label: string;
  onClick: () => void;
  active?: boolean;
  danger?: boolean;
  badge?: number;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      title={props.label}
      aria-label={props.label}
      data-testid={props.testId}
      className={`relative flex min-w-16 flex-col items-center gap-1 rounded-xl px-3 py-2 text-xs transition ${
        props.danger ? "bg-red-600 text-white hover:bg-red-500" : props.active ? "bg-white/20 text-white" : "text-slate-200 hover:bg-white/10"
      }`}
    >
      {props.children}
      <span className="hidden whitespace-nowrap sm:inline">{props.label}</span>
      {!!props.badge && (
        <span className="absolute -top-1 end-1 rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white" data-testid="chat-badge">
          {props.badge}
        </span>
      )}
    </button>
  );
}

export function ControlBar(props: {
  layout: LayoutMode;
  onLayout: (l: LayoutMode) => void;
  panel: "chat" | "people" | null;
  onPanel: (p: "chat" | "people" | null) => void;
  unread: number;
  participantCount: number;
  onError: (msg: string) => void;
  canRecord: boolean;
  recording: boolean;
  onRecord: () => void;
  onLeave: () => void;
}) {
  const t = useTranslations("room");
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled, isScreenShareEnabled } = useLocalParticipant();
  const [busy, setBusy] = useState(false);

  async function safe(fn: () => Promise<unknown>, errMsg?: string) {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      console.warn(e);
      if (errMsg) props.onError(errMsg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-center gap-1 bg-slate-950/90 px-2 py-2">
      <CtrlButton
        label={isMicrophoneEnabled ? t("muteMic") : t("unmuteMic")}
        onClick={() => safe(() => localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled))}
        danger={!isMicrophoneEnabled}
        testId="toggle-mic"
      >
        {isMicrophoneEnabled ? <Mic size={20} /> : <MicOff size={20} />}
      </CtrlButton>
      <CtrlButton
        label={isCameraEnabled ? t("camOff") : t("camOn")}
        onClick={() => safe(() => localParticipant.setCameraEnabled(!isCameraEnabled))}
        danger={!isCameraEnabled}
        testId="toggle-camera"
      >
        {isCameraEnabled ? <Video size={20} /> : <VideoOff size={20} />}
      </CtrlButton>
      {canShareScreen() && (
        <CtrlButton
          label={isScreenShareEnabled ? t("stopShare") : t("shareScreen")}
          onClick={() =>
            safe(() => localParticipant.setScreenShareEnabled(!isScreenShareEnabled, { audio: true }), t("screenShareError"))
          }
          active={isScreenShareEnabled}
          testId="toggle-screen"
        >
          {isScreenShareEnabled ? <MonitorX size={20} /> : <MonitorUp size={20} />}
        </CtrlButton>
      )}
      <CtrlButton
        label={t("chat")}
        onClick={() => props.onPanel(props.panel === "chat" ? null : "chat")}
        active={props.panel === "chat"}
        badge={props.panel === "chat" ? 0 : props.unread}
        testId="toggle-chat"
      >
        <MessageSquare size={20} />
      </CtrlButton>
      <CtrlButton
        label={t("participants", { count: props.participantCount })}
        onClick={() => props.onPanel(props.panel === "people" ? null : "people")}
        active={props.panel === "people"}
        testId="toggle-people"
      >
        <Users size={20} />
      </CtrlButton>
      <CtrlButton
        label={props.layout === "gallery" ? t("speaker") : t("gallery")}
        onClick={() => props.onLayout(props.layout === "gallery" ? "speaker" : "gallery")}
        testId="toggle-layout"
      >
        {props.layout === "gallery" ? <UserRound size={20} /> : <LayoutGrid size={20} />}
      </CtrlButton>
      {props.canRecord && (
        <CtrlButton
          label={props.recording ? t("stopRecording") : t("record")}
          onClick={props.onRecord}
          active={props.recording}
          testId="toggle-record"
        >
          <Circle size={20} className={props.recording ? "fill-red-500 text-red-500" : ""} />
        </CtrlButton>
      )}
      <CtrlButton label={t("leave")} onClick={props.onLeave} danger testId="leave">
        <LogOut size={20} />
      </CtrlButton>
    </div>
  );
}
