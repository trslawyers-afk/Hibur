"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import {
  isTrackReference,
  useIsMuted,
  useIsSpeaking,
  useLocalParticipant,
  useSpeakingParticipants,
  VideoTrack,
  type TrackReferenceOrPlaceholder,
} from "@livekit/components-react";
import { Track } from "livekit-client";
import { Mic, MicOff, MonitorUp, MonitorX, Video, VideoOff } from "lucide-react";

/**
 * Floating window: a small always-on-top window (Document Picture-in-Picture) that stays over
 * every other app, with the other participants' video and the main controls.
 * Opens by itself when I start sharing my screen, and from the "More" menu at any time.
 * Chrome and Edge on computers support it; elsewhere the "More" menu offers the browser's
 * plain video picture-in-picture instead.
 */

interface DocumentPiP {
  requestWindow: (opts?: { width?: number; height?: number }) => Promise<Window>;
  window: Window | null;
}

function documentPiP(): DocumentPiP | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as Window & { documentPictureInPicture?: DocumentPiP }).documentPictureInPicture;
}

/** The floating window is a separate document: give it this page's styles */
function copyStyles(from: Document, to: Document) {
  for (const sheet of Array.from(from.styleSheets)) {
    try {
      const style = to.createElement("style");
      style.textContent = Array.from(sheet.cssRules)
        .map((r) => r.cssText)
        .join("\n");
      to.head.appendChild(style);
    } catch {
      if (!sheet.href) continue;
      const link = to.createElement("link");
      link.rel = "stylesheet";
      link.href = sheet.href;
      to.head.appendChild(link);
    }
  }
  const html = from.documentElement;
  to.documentElement.lang = html.lang;
  to.documentElement.dir = html.dir;
  // CSS variables such as the brand color live on <html>
  const inline = html.getAttribute("style");
  if (inline) to.documentElement.setAttribute("style", inline);
}

export function useFloatingWindow(title: string) {
  const [win, setWin] = useState<Window | null>(null);
  const [supported, setSupported] = useState(false);
  const titleRef = useRef(title);
  titleRef.current = title;

  useEffect(() => setSupported(!!documentPiP()), []);

  const open = useCallback(async (): Promise<Window | null> => {
    const api = documentPiP();
    if (!api) return null;
    if (api.window) return api.window;
    const w = await api.requestWindow({ width: 360, height: 440 });
    copyStyles(document, w.document);
    w.document.title = titleRef.current;
    w.document.body.className = "m-0 h-screen overflow-hidden";
    // Inline, so it wins over the site's light page background
    w.document.body.style.background = "#0f172a";
    w.document.body.style.color = "#fff";
    w.addEventListener("pagehide", () => setWin(null), { once: true });
    setWin(w);
    return w;
  }, []);

  const close = useCallback(() => {
    documentPiP()?.window?.close();
    setWin(null);
  }, []);

  // Chrome can open it by itself when I switch to another tab during the meeting
  useEffect(() => {
    if (!documentPiP() || !("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler("enterpictureinpicture" as MediaSessionAction, () => void open());
    } catch {
      /* not supported in this browser */
    }
    return () => {
      try {
        navigator.mediaSession.setActionHandler("enterpictureinpicture" as MediaSessionAction, null);
      } catch {
        /* ignore */
      }
    };
  }, [open]);

  // Leaving the meeting closes it
  useEffect(() => () => documentPiP()?.window?.close(), []);

  return { supported, win, open, close };
}

/** Where there is no floating window: put a participant's video in the browser's own picture-in-picture */
export function videoPipSupported(): boolean {
  return typeof document !== "undefined" && !!document.pictureInPictureEnabled;
}

export async function openVideoPip(): Promise<boolean> {
  const videos = Array.from(
    document.querySelectorAll<HTMLVideoElement>('video[data-lk-local-participant="false"][data-lk-source="camera"]'),
  );
  const video = videos.find((v) => v.readyState >= 2) ?? videos[0];
  if (!video) return false;
  try {
    if (document.pictureInPictureElement) await document.exitPictureInPicture();
    else await video.requestPictureInPicture();
    return true;
  } catch {
    return false;
  }
}

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase() || "?"
  );
}

function FloatTile({ trackRef }: { trackRef: TrackReferenceOrPlaceholder }) {
  const speaking = useIsSpeaking(trackRef.participant);
  const camMuted = useIsMuted(trackRef);
  const micMuted = useIsMuted({ participant: trackRef.participant, source: Track.Source.Microphone });
  const name = trackRef.participant.name || trackRef.participant.identity;
  return (
    <div
      className={`relative flex min-h-0 items-center justify-center overflow-hidden rounded-lg bg-slate-800 ${
        speaking ? "ring-2 ring-emerald-400" : ""
      }`}
      data-testid="float-tile"
    >
      {isTrackReference(trackRef) && !camMuted ? (
        <VideoTrack trackRef={trackRef} className="h-full w-full object-cover" />
      ) : (
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-brand text-lg font-bold">{initials(name)}</span>
      )}
      <span className="absolute bottom-1 start-1 flex max-w-[90%] items-center gap-1 truncate rounded bg-black/60 px-1.5 text-[11px]">
        {micMuted && <MicOff size={10} className="shrink-0 text-red-400" />}
        <span className="truncate">{name}</span>
      </span>
    </div>
  );
}

function FloatButton(props: { label: string; onClick: () => void; danger?: boolean; active?: boolean; testId: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      title={props.label}
      aria-label={props.label}
      data-testid={props.testId}
      className={`flex h-10 w-10 items-center justify-center rounded-full ${
        props.danger ? "bg-red-600 hover:bg-red-500" : props.active ? "bg-brand" : "bg-white/15 hover:bg-white/25"
      }`}
    >
      {props.children}
    </button>
  );
}

/** What the floating window shows: the others' video (whoever speaks first) and the main buttons */
export function FloatingView(props: {
  win: Window;
  cameraTracks: TrackReferenceOrPlaceholder[];
  screenTracks: TrackReferenceOrPlaceholder[];
  canShare: boolean;
  onShare: (enable: boolean) => Promise<void>;
  onError: (msg: string) => void;
}) {
  const t = useTranslations("room");
  const tf = useTranslations("features");
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled, isScreenShareEnabled } = useLocalParticipant();
  const speaking = useSpeakingParticipants();

  const tiles = useMemo(() => {
    const speakingIds = speaking.map((p) => p.identity);
    const others = props.cameraTracks.filter((tr) => tr.participant.identity !== localParticipant.identity);
    const rank = (tr: TrackReferenceOrPlaceholder) => {
      const i = speakingIds.indexOf(tr.participant.identity);
      return i === -1 ? 1000 : i;
    };
    return [...others].sort((a, b) => rank(a) - rank(b)).slice(0, 4);
  }, [props.cameraTracks, speaking, localParticipant.identity]);

  const cols = tiles.length <= 1 ? "grid-cols-1" : "grid-cols-2";
  // A small preview of what I am sharing, so I can see what the others see
  const myScreen = props.screenTracks.find((tr) => tr.participant.identity === localParticipant.identity && isTrackReference(tr));

  return createPortal(
    <div className="flex h-full flex-col gap-2 p-2" data-testid="float-view">
      {isScreenShareEnabled && (
        <div className="flex items-center justify-center gap-2 rounded-lg bg-red-600/90 px-2 py-1 text-xs" data-testid="float-sharing">
          <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
          {tf("floatSharing")}
        </div>
      )}
      {isScreenShareEnabled && myScreen && isTrackReference(myScreen) && (
        <div className="relative aspect-video max-h-[45%] w-full shrink-0 overflow-hidden rounded-lg bg-black" data-testid="float-screen">
          <VideoTrack trackRef={myScreen} className="h-full w-full object-contain" />
          <span className="absolute bottom-1 start-1 rounded bg-black/60 px-1.5 text-[11px]">{tf("floatMyScreen")}</span>
        </div>
      )}
      {tiles.length > 0 ? (
        <div className={`grid min-h-0 flex-1 gap-1.5 ${cols}`}>
          {tiles.map((tr) => (
            <FloatTile key={`${tr.participant.identity}`} trackRef={tr} />
          ))}
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center text-center text-sm text-slate-300">{tf("floatAlone")}</div>
      )}
      <div className="flex items-center justify-center gap-2">
        <FloatButton
          label={isMicrophoneEnabled ? t("muteMic") : t("unmuteMic")}
          onClick={() => void localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled).catch(() => undefined)}
          danger={!isMicrophoneEnabled}
          testId="float-mic"
        >
          {isMicrophoneEnabled ? <Mic size={18} /> : <MicOff size={18} />}
        </FloatButton>
        <FloatButton
          label={isCameraEnabled ? t("camOff") : t("camOn")}
          onClick={() => void localParticipant.setCameraEnabled(!isCameraEnabled).catch(() => undefined)}
          danger={!isCameraEnabled}
          testId="float-camera"
        >
          {isCameraEnabled ? <Video size={18} /> : <VideoOff size={18} />}
        </FloatButton>
        {props.canShare && (
          <FloatButton
            label={isScreenShareEnabled ? t("stopShare") : t("shareScreen")}
            onClick={() => void props.onShare(!isScreenShareEnabled).catch(() => props.onError(t("screenShareError")))}
            active={isScreenShareEnabled}
            testId="float-share"
          >
            {isScreenShareEnabled ? <MonitorX size={18} /> : <MonitorUp size={18} />}
          </FloatButton>
        )}
      </div>
    </div>,
    props.win.document.body,
  );
}
