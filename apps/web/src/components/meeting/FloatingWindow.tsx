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
  for (const id of speakingIds) {
    const tr = others.find((o) => o.participant.identity === id);
    if (tr) return tr;
  }
  return others.find((tr) => !!liveTrack(tr)) ?? others[0];
}

function liveTrack(tr: TrackReferenceOrPlaceholder | undefined): MediaStreamTrack | undefined {
  if (!tr || !isTrackReference(tr) || tr.publication.isMuted) return undefined;
  const t = tr.publication.track?.mediaStreamTrack;
  return t && t.readyState === "live" ? t : undefined;
}

/** A hidden video that plays one participant's camera, to draw from */
function sourceVideo(): HTMLVideoElement {
  const v = document.createElement("video");
  v.muted = true;
  v.autoplay = true;
  v.playsInline = true;
  v.setAttribute("playsinline", "");
  hide(v);
  document.body.appendChild(v);
  return v;
}

/** Must be on the page (and "visible") for phones to play and float it, but nobody needs to see it */
function hide(el: HTMLElement) {
  Object.assign(el.style, {
    position: "fixed",
    bottom: "0",
    left: "0",
    width: "64px",
    height: "36px",
    opacity: "0.01",
    pointerEvents: "none",
    zIndex: "-1",
  });
}

function setSource(v: HTMLVideoElement, track: MediaStreamTrack | undefined) {
  const current = (v.srcObject as MediaStream | null)?.getVideoTracks()[0];
  if (current === track) return;
  v.srcObject = track ? new MediaStream([track]) : null;
  if (track) void v.play().catch(() => undefined);
}

/** Draws a video to fill the box (cropping the sides), or the person's initials when there is none */
function drawPerson(
  ctx: CanvasRenderingContext2D,
  v: HTMLVideoElement,
  hasVideo: boolean,
  name: string,
  x: number,
  y: number,
  w: number,
  h: number,
  brand: string,
) {
  ctx.fillStyle = "#1e293b";
  ctx.fillRect(x, y, w, h);
  if (hasVideo && v.videoWidth > 0) {
    const scale = Math.max(w / v.videoWidth, h / v.videoHeight);
    const sw = w / scale;
    const sh = h / scale;
    ctx.drawImage(v, (v.videoWidth - sw) / 2, (v.videoHeight - sh) / 2, sw, sh, x, y, w, h);
  } else {
    const r = Math.min(w, h) * 0.22;
    ctx.fillStyle = brand;
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `bold ${Math.round(r * 0.8)}px Arial, sans-serif`;
    ctx.fillText(initials(name), x + w / 2, y + h / 2);
  }
  if (name) {
    ctx.font = `${Math.max(14, Math.round(h * 0.07))}px Arial, sans-serif`;
    const tw = Math.min(ctx.measureText(name).width + 12, w - 8);
    const lh = Math.max(20, Math.round(h * 0.1));
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    ctx.fillRect(x + 4, y + h - lh - 4, tw, lh);
    ctx.fillStyle = "#fff";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(name, x + 10, y + h - lh / 2 - 4, tw - 12);
  }
}

/** A clock that keeps ticking while the app is in the background (page timers slow down there) */
function backgroundTicker(fps: number, tick: () => void): () => void {
  try {
    const src = `setInterval(() => postMessage(0), ${Math.round(1000 / fps)});`;
    const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
    const w = new Worker(url);
    w.onmessage = tick;
    return () => {
      w.terminate();
      URL.revokeObjectURL(url);
    };
  } catch {
    const id = window.setInterval(tick, 1000 / fps);
    return () => window.clearInterval(id);
  }
}

/**
 * Phones (and browsers without the floating window): one video of the meeting that floats over
 * other apps when I leave the meeting: whoever is speaking, with me in a small box in the corner
 * (just me while I am alone). iPhones float it by themselves when the app is left
 * (autopictureinpicture); elsewhere the browser asks the page (media session), or I tap
 * "Floating window" in the "More" menu.
 */
export function useVideoFloat(enabled: boolean, tracks: TrackReferenceOrPlaceholder[], me: string, myName: string) {
  const videoRef = useRef<PipVideo | null>(null);
  const sources = useRef<{ other: HTMLVideoElement; self: HTMLVideoElement } | null>(null);
  const scene = useRef({ otherName: "", otherVideo: false, selfVideo: false, alone: true, myName });
  const [floating, setFloating] = useState(false);
  const speaking = useSpeakingParticipants();

  useEffect(() => {
    if (!enabled) return;
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 360;
    const ctx = canvas.getContext("2d")!;
    const other = sourceVideo();
    const self = sourceVideo();
    sources.current = { other, self };
    const brand = getComputedStyle(document.documentElement).getPropertyValue("--brand").trim() || "#2563eb";

    const draw = () => {
      const s = scene.current;
      const W = canvas.width;
      const H = canvas.height;
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(0, 0, W, H);
      if (s.alone) {
        drawPerson(ctx, self, s.selfVideo, s.myName, 0, 0, W, H, brand);
        return;
      }
      drawPerson(ctx, other, s.otherVideo, s.otherName, 0, 0, W, H, brand);
      // Me, small, in the corner
      const w = Math.round(W * 0.3);
      const h = Math.round((w * 9) / 16);
      const x = W - w - 10;
      const y = H - h - 10;
      ctx.fillStyle = "#fff";
      ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
      drawPerson(ctx, self, s.selfVideo, "", x, y, w, h, brand);
    };
    draw();
    const stopTicker = backgroundTicker(15, draw);

    const v = document.createElement("video") as PipVideo;
    v.muted = true;
    v.autoplay = true;
    v.playsInline = true;
    v.setAttribute("playsinline", "");
    v.setAttribute("autopictureinpicture", "");
    v.autoPictureInPicture = true;
    v.dataset.testid = "float-video";
    hide(v);
    const on = () => setFloating(true);
    const off = () => setFloating(false);
    v.addEventListener("enterpictureinpicture", on);
    v.addEventListener("leavepictureinpicture", off);
    v.addEventListener("webkitpresentationmodechanged", () => setFloating(v.webkitPresentationMode === "picture-in-picture"));
    document.body.appendChild(v);
    v.srcObject = canvas.captureStream(15);
    void v.play().catch(() => undefined);
    videoRef.current = v;

    return () => {
      stopTicker();
      if (document.pictureInPictureElement === v) void document.exitPictureInPicture().catch(() => undefined);
      for (const el of [v, other, self]) {
        el.srcObject = null;
        el.remove();
      }
      videoRef.current = null;
      sources.current = null;
    };
  }, [enabled]);

  const speakingIds = useMemo(() => speaking.map((p) => p.identity), [speaking]);
  const pick = enabled ? pickFloat(tracks, speakingIds, me) : undefined;
  const otherTrack = liveTrack(pick);
  const selfTrack = enabled ? liveTrack(tracks.find((tr) => tr.participant.identity === me)) : undefined;
  const otherName = pick ? pick.participant.name || pick.participant.identity : "";

  useEffect(() => {
    scene.current = { otherName, otherVideo: !!otherTrack, selfVideo: !!selfTrack, alone: !pick, myName };
    const s = sources.current;
    if (!s) return;
    setSource(s.other, otherTrack);
    setSource(s.self, selfTrack);
  }, [otherTrack, selfTrack, otherName, pick, myName, enabled]);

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
  // Me, small, in the corner (as in the meeting)
  const myCamera = props.cameraTracks.find((tr) => tr.participant.identity === localParticipant.identity);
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
        <div className={`relative grid min-h-0 flex-1 gap-1.5 ${cols}`}>
          {myCamera && isTrackReference(myCamera) && isCameraEnabled && (
            <div
              className="absolute bottom-1 end-1 z-10 aspect-video w-1/3 overflow-hidden rounded-md border-2 border-white bg-black"
              data-testid="float-self"
            >
              <VideoTrack trackRef={myCamera} className="h-full w-full object-cover" />
            </div>
          )}
          {tiles.map((tr) => (
            <FloatTile key={`${tr.participant.identity}`} trackRef={tr} />
          ))}
        </div>
      ) : (
        <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-lg bg-slate-800 text-center text-sm text-slate-300">
          {myCamera && isTrackReference(myCamera) && isCameraEnabled ? (
            <>
              <VideoTrack trackRef={myCamera} className="h-full w-full object-cover" data-testid="float-self" />
              <span className="absolute top-1 start-1 rounded bg-black/60 px-1.5 text-[11px]">{tf("floatAlone")}</span>
            </>
          ) : (
            tf("floatAlone")
          )}
        </div>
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
