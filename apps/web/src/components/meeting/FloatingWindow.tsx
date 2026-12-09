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
 * Opens by itself when I start sharing my screen or switch to another tab, from the "More" menu at
 * any time, and at the start of every meeting with "Always floating" (on by default in the app).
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

export function useFloatingWindow(title: string, fallback?: () => void) {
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

  // The browser may open it by itself when I leave the meeting's tab or app during the meeting.
  // Where there is no floating window (phones), the meeting's video floats instead.
  const fallbackRef = useRef(fallback);
  fallbackRef.current = fallback;
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler("enterpictureinpicture" as MediaSessionAction, () => {
        if (documentPiP()) void open();
        else fallbackRef.current?.();
      });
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

/** Where there is no floating window (phones): the browser's own video picture-in-picture */
export function videoPipSupported(): boolean {
  if (typeof document === "undefined") return false;
  const v = document.createElement("video") as HTMLVideoElement & { webkitSupportsPresentationMode?: (m: string) => boolean };
  return !!document.pictureInPictureEnabled || !!v.webkitSupportsPresentationMode?.("picture-in-picture");
}

type PipVideo = HTMLVideoElement & {
  autoPictureInPicture?: boolean;
  webkitSetPresentationMode?: (mode: string) => void;
  webkitPresentationMode?: string;
};

/** The person to show while floating: whoever speaks, else the first other participant with video */
function pickFloat(tracks: TrackReferenceOrPlaceholder[], speakingIds: string[], me: string) {
  const others = tracks.filter((tr) => tr.participant.identity !== me);
  const withVideo = (tr: TrackReferenceOrPlaceholder) =>
    isTrackReference(tr) && !tr.publication.isMuted && !!tr.publication.track?.mediaStreamTrack;
  for (const id of speakingIds) {
    const tr = others.find((o) => o.participant.identity === id);
    if (tr) return tr;
  }
  return others.find(withVideo) ?? others[0];
}

/** A still picture with the speaker's initials, for someone whose camera is off */
function avatarStream(canvas: HTMLCanvasElement, name: string): MediaStream {
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--brand").trim() || "#2563eb";
  ctx.beginPath();
  ctx.arc(canvas.width / 2, canvas.height / 2 - 14, 52, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "bold 40px Arial, sans-serif";
  ctx.fillText(initials(name), canvas.width / 2, canvas.height / 2 - 14);
  ctx.font = "22px Arial, sans-serif";
  ctx.fillText(name.slice(0, 30), canvas.width / 2, canvas.height - 34);
  return canvas.captureStream(1);
}

/**
 * Phones (and browsers without the floating window): one video of the meeting that floats over
 * other apps when I leave the meeting. It shows whoever is speaking. iPhones float it by
 * themselves when the app is left (autopictureinpicture); elsewhere the browser asks the page
 * (media session), or I tap "Floating window" in the "More" menu.
 */
export function useVideoFloat(enabled: boolean, tracks: TrackReferenceOrPlaceholder[], me: string) {
  const videoRef = useRef<PipVideo | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [floating, setFloating] = useState(false);
  const speaking = useSpeakingParticipants();

  useEffect(() => {
    if (!enabled) return;
    const v = document.createElement("video") as PipVideo;
    v.muted = true;
    v.autoplay = true;
    v.playsInline = true;
    v.setAttribute("playsinline", "");
    v.setAttribute("autopictureinpicture", "");
    v.autoPictureInPicture = true;
    v.dataset.testid = "float-video";
    // Must be on the page (and "visible") for the phone to float it, but nobody needs to see it here
    Object.assign(v.style, {
      position: "fixed",
      bottom: "0",
      left: "0",
      width: "64px",
      height: "36px",
      opacity: "0.01",
      pointerEvents: "none",
      zIndex: "-1",
    });
    const on = () => setFloating(true);
    const off = () => setFloating(false);
    v.addEventListener("enterpictureinpicture", on);
    v.addEventListener("leavepictureinpicture", off);
    v.addEventListener("webkitpresentationmodechanged", () => setFloating(v.webkitPresentationMode === "picture-in-picture"));
    document.body.appendChild(v);
    videoRef.current = v;
    const c = document.createElement("canvas");
    c.width = 480;
    c.height = 270;
    canvasRef.current = c;
    return () => {
      if (document.pictureInPictureElement === v) void document.exitPictureInPicture().catch(() => undefined);
      v.srcObject = null;
      v.remove();
      videoRef.current = null;
      canvasRef.current = null;
    };
  }, [enabled]);

  const speakingIds = useMemo(() => speaking.map((p) => p.identity), [speaking]);
  const pick = enabled ? pickFloat(tracks, speakingIds, me) : undefined;
  const mediaTrack =
    pick && isTrackReference(pick) && !pick.publication.isMuted ? pick.publication.track?.mediaStreamTrack : undefined;
  const name = pick ? pick.participant.name || pick.participant.identity : "";

  useEffect(() => {
    const v = videoRef.current;
    const c = canvasRef.current;
    if (!v || !c) return;
    v.srcObject = mediaTrack ? new MediaStream([mediaTrack]) : avatarStream(c, name || "…");
    void v.play().catch(() => undefined);
  }, [mediaTrack, name, enabled]);

  const toggle = useCallback(async (): Promise<boolean> => {
    const v = videoRef.current;
    if (!v) return false;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        return true;
      }
      if (v.readyState < 2) await new Promise((r) => v.addEventListener("loadeddata", r, { once: true }));
      if (v.requestPictureInPicture && document.pictureInPictureEnabled) await v.requestPictureInPicture();
      else v.webkitSetPresentationMode?.(v.webkitPresentationMode === "picture-in-picture" ? "inline" : "picture-in-picture");
      return true;
    } catch {
      return false;
    }
  }, []);

  return { floating, toggle };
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
