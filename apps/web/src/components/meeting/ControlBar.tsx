"use client";

import { useState } from "react";
import { canShareScreen } from "@/lib/livekit-url";
import { useTranslations } from "next-intl";
import { useLocalParticipant } from "@livekit/components-react";
import {
  BarChart3,
  Captions,
  Circle,
  Ellipsis,
  Hand,
  ImageIcon,
  PencilLine,
  SmilePlus,
  Split,
  LayoutGrid,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  MonitorX,
  UserRound,
  AudioLines,
  MessageCircleQuestionMark as MessageCircleQuestion,
  Timer,
  PictureInPicture2,
  Languages,
  Pin,
  Users,
  Video,
  VideoOff,
} from "lucide-react";
import type { LayoutMode } from "./Stage";
import { ReactionPicker } from "./Reactions";

export type PanelKind = "chat" | "people" | "polls" | "background" | "breakout" | "qa";

export interface MoreItem {
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  active?: boolean;
  badge?: number;
  testId: string;
  /** Shown in this menu only on phones (on wider screens it has its own button) */
  mobileOnly?: boolean;
}

function CtrlButton(props: {
  label: string;
  onClick: () => void;
  active?: boolean;
  danger?: boolean;
  badge?: number;
  children: React.ReactNode;
  testId?: string;
  /** Phones show only the main buttons; this one moves into "More" there */
  desktopOnly?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      title={props.label}
      aria-label={props.label}
      data-testid={props.testId}
      className={`relative ${props.desktopOnly ? "hidden sm:flex" : "flex"} min-w-11 flex-col items-center gap-1 rounded-xl px-2 py-2 text-xs transition sm:min-w-16 sm:px-3 ${
        props.danger ? "bg-red-600 text-white hover:bg-red-500" : props.active ? "bg-white/20 text-white" : "text-slate-200 hover:bg-white/10"
      }`}
    >
      {props.children}
      <span className="hidden whitespace-nowrap sm:inline">{props.label}</span>
      {!!props.badge && (
        <span className="absolute -top-1 end-1 rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white" data-testid={props.testId === "toggle-chat" ? "chat-badge" : `${props.testId}-badge`}>
          {props.badge}
        </span>
      )}
    </button>
  );
}

export function ControlBar(props: {
  layout: LayoutMode;
  onLayout: (l: LayoutMode) => void;
  panel: PanelKind | null;
  onPanel: (p: PanelKind | null) => void;
  unread: number;
  participantCount: number;
  onError: (msg: string) => void;
  canRecord: boolean;
  recording: boolean;
  onRecord: () => void;
  onLeave: () => void;
  handRaised: boolean;
  onHand: () => void;
  onReact: (emoji: string) => void;
  whiteboardOpen: boolean;
  whiteboardUnseen: boolean;
  onWhiteboard: () => void;
  pollsUnseen: number;
  /** Starts or stops sharing my screen (also opens the floating window) */
  onShareScreen: (enable: boolean) => Promise<void>;
  more: MoreItem[];
}) {
  const t = useTranslations("room");
  const [picker, setPicker] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const togglePanel = (p: PanelKind) => props.onPanel(props.panel === p ? null : p);
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled, isScreenShareEnabled } = useLocalParticipant();
  const [busy, setBusy] = useState(false);

  // On phones these live in the "More" menu instead of the bar
  const phoneItems: MoreItem[] = [
    {
      label: t("whiteboard"),
      icon: <PencilLine size={18} />,
      onClick: props.onWhiteboard,
      active: props.whiteboardOpen,
      badge: props.whiteboardUnseen && !props.whiteboardOpen ? 1 : 0,
      testId: "more-whiteboard",
      mobileOnly: true,
    },
    {
      label: t("polls"),
      icon: <BarChart3 size={18} />,
      onClick: () => togglePanel("polls"),
      active: props.panel === "polls",
      badge: props.panel === "polls" ? 0 : props.pollsUnseen,
      testId: "more-polls",
      mobileOnly: true,
    },
    {
      label: props.layout === "gallery" ? t("speaker") : t("gallery"),
      icon: props.layout === "gallery" ? <UserRound size={18} /> : <LayoutGrid size={18} />,
      onClick: () => props.onLayout(props.layout === "gallery" ? "speaker" : "gallery"),
      testId: "more-layout",
      mobileOnly: true,
    },
    ...(props.canRecord
      ? [
          {
            label: props.recording ? t("stopRecording") : t("record"),
            icon: <Circle size={18} className={props.recording ? "fill-red-500 text-red-500" : ""} />,
            onClick: props.onRecord,
            active: props.recording,
            testId: "more-record",
            mobileOnly: true,
          },
        ]
      : []),
  ];
  const menuItems = [...phoneItems, ...props.more];
  const desktopBadge = props.more.reduce((n, m) => n + (m.badge ?? 0), 0);
  const phoneBadge = desktopBadge + phoneItems.reduce((n, m) => n + (m.badge ?? 0), 0);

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
    <div className="relative flex flex-wrap items-center justify-center gap-0.5 bg-slate-950/90 px-1 py-1.5 sm:gap-1 sm:px-2 sm:py-2">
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
            safe(() => props.onShareScreen(!isScreenShareEnabled), t("screenShareError"))
          }
          active={isScreenShareEnabled}
          testId="toggle-screen"
        >
          {isScreenShareEnabled ? <MonitorX size={20} /> : <MonitorUp size={20} />}
        </CtrlButton>
      )}
      <CtrlButton
        label={t("chat")}
        onClick={() => togglePanel("chat")}
        active={props.panel === "chat"}
        badge={props.panel === "chat" ? 0 : props.unread}
        testId="toggle-chat"
      >
        <MessageSquare size={20} />
      </CtrlButton>
      <CtrlButton
        label={t("participants", { count: props.participantCount })}
        onClick={() => togglePanel("people")}
        active={props.panel === "people"}
        testId="toggle-people"
      >
        <Users size={20} />
      </CtrlButton>
      <div className="sm:relative">
        <CtrlButton label={t("react")} onClick={() => setPicker((v) => !v)} active={picker || props.handRaised} testId="toggle-reactions">
          {props.handRaised ? <Hand size={20} className="text-amber-300" /> : <SmilePlus size={20} />}
        </CtrlButton>
        {picker && (
          <ReactionPicker
            handRaised={props.handRaised}
            onHand={props.onHand}
            onReact={(e) => {
              props.onReact(e);
            }}
            onClose={() => setPicker(false)}
          />
        )}
      </div>
      <CtrlButton
        label={t("whiteboard")}
        onClick={props.onWhiteboard}
        active={props.whiteboardOpen}
        badge={props.whiteboardUnseen && !props.whiteboardOpen ? 1 : 0}
        testId="toggle-whiteboard"
          desktopOnly
      >
        <PencilLine size={20} />
      </CtrlButton>
      <CtrlButton
        label={t("polls")}
        onClick={() => togglePanel("polls")}
        active={props.panel === "polls"}
        badge={props.panel === "polls" ? 0 : props.pollsUnseen}
        testId="toggle-polls"
          desktopOnly
      >
        <BarChart3 size={20} />
      </CtrlButton>
      <CtrlButton
        label={props.layout === "gallery" ? t("speaker") : t("gallery")}
        onClick={() => props.onLayout(props.layout === "gallery" ? "speaker" : "gallery")}
        testId="toggle-layout"
          desktopOnly
      >
        {props.layout === "gallery" ? <UserRound size={20} /> : <LayoutGrid size={20} />}
      </CtrlButton>
      {props.canRecord && (
        <CtrlButton
          label={props.recording ? t("stopRecording") : t("record")}
          onClick={props.onRecord}
          active={props.recording}
          testId="toggle-record"
          desktopOnly
        >
          <Circle size={20} className={props.recording ? "fill-red-500 text-red-500" : ""} />
        </CtrlButton>
      )}
      {/* On phones the menu spans the screen width (anchored to the bar), elsewhere it opens above the button */}
      <div className="sm:relative">
        <CtrlButton
          label={t("more")}
          onClick={() => setMoreOpen((v) => !v)}
          active={moreOpen}
          badge={moreOpen ? 0 : desktopBadge}
          testId="toggle-more"
        >
          <Ellipsis size={20} />
          {!moreOpen && phoneBadge > desktopBadge && (
            <span className="absolute -top-1 end-1 h-2.5 w-2.5 rounded-full bg-red-500 sm:hidden" aria-hidden />
          )}
        </CtrlButton>
        {moreOpen && (
          <div
            className="absolute inset-x-2 bottom-full z-30 mb-2 max-h-[70dvh] overflow-y-auto rounded-xl bg-slate-800 py-1 shadow-xl sm:inset-x-auto sm:end-0 sm:w-60"
            data-testid="more-menu"
          >
            {menuItems.map((m) => (
              <button
                key={m.testId}
                type="button"
                className={`${m.mobileOnly ? "flex sm:hidden" : "flex"} w-full items-center gap-3 px-4 py-3 text-start text-sm hover:bg-white/10 sm:py-2.5 ${m.active ? "text-amber-300" : ""}`}
                onClick={() => {
                  setMoreOpen(false);
                  m.onClick();
                }}
                data-testid={m.testId}
              >
                {m.icon}
                <span className="flex-1">{m.label}</span>
                {!!m.badge && <span className="rounded-full bg-red-500 px-1.5 text-[10px] font-bold">{m.badge}</span>}
              </button>
            ))}
          </div>
        )}
      </div>
      <CtrlButton label={t("leave")} onClick={props.onLeave} danger testId="leave">
        <LogOut size={20} />
      </CtrlButton>
    </div>
  );
}

export const MoreIcons = { Captions, ImageIcon, Split, AudioLines, MessageCircleQuestion, Timer, PictureInPicture2, Languages, Pin };
