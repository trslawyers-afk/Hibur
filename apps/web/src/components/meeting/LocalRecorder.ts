"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRoomContext } from "@livekit/components-react";
import { RoomEvent, Track, type RemoteTrack, type Room } from "livekit-client";

/**
 * Recording on the host's own device: free, with no storage and no time limit.
 * On a computer the picture is this meeting tab (the browser asks which tab, with this one
 * suggested). Phones cannot record their screen, so there the picture is drawn here from the
 * participants' videos (a grid, or the shared screen when someone shares).
 * The sound is everyone's voice mixed together (the remote participants and my microphone).
 * When it stops, the file is saved to the device (Downloads, or the phone's share sheet).
 */

/** Phones and tablets, and any browser that cannot record a tab */
export function usesDrawnRecording(): boolean {
  const canCaptureTab = !!navigator.mediaDevices && "getDisplayMedia" in navigator.mediaDevices;
  const touchOnly = window.matchMedia?.("(pointer: coarse)").matches && !window.matchMedia?.("(any-pointer: fine)").matches;
  return !canCaptureTab || !!touchOnly;
}

export function localRecordingSupported(): boolean {
  if (typeof window === "undefined" || typeof MediaRecorder === "undefined") return false;
  if (!usesDrawnRecording()) return true;
  return typeof HTMLCanvasElement !== "undefined" && "captureStream" in HTMLCanvasElement.prototype;
}

function pickMime(): { mime: string; ext: string } {
  const options = [
    { mime: "video/mp4;codecs=avc1,mp4a.40.2", ext: "mp4" },
    { mime: "video/webm;codecs=vp9,opus", ext: "webm" },
    { mime: "video/webm;codecs=vp8,opus", ext: "webm" },
    { mime: "video/webm", ext: "webm" },
    { mime: "video/mp4", ext: "mp4" },
  ];
  return options.find((o) => MediaRecorder.isTypeSupported(o.mime)) ?? { mime: "", ext: "webm" };
}

/** Mixes every voice in the meeting into one sound track, including people who join later */
class AudioMix {
  ctx = new AudioContext();
  dest = this.ctx.createMediaStreamDestination();
  private sources = new Map<string, MediaStreamAudioSourceNode>();

  add(track: MediaStreamTrack) {
    if (this.sources.has(track.id)) return;
    const src = this.ctx.createMediaStreamSource(new MediaStream([track]));
    src.connect(this.dest);
    this.sources.set(track.id, src);
  }

  remove(track: MediaStreamTrack) {
    this.sources.get(track.id)?.disconnect();
    this.sources.delete(track.id);
  }

  close() {
    this.sources.forEach((s) => s.disconnect());
    this.sources.clear();
    void this.ctx.close().catch(() => undefined);
  }
}

function collectAudio(room: Room, mix: AudioMix) {
  for (const p of room.remoteParticipants.values()) {
    for (const pub of p.audioTrackPublications.values()) {
      if (pub.track?.mediaStreamTrack) mix.add(pub.track.mediaStreamTrack);
    }
  }
  const mic = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track?.mediaStreamTrack;
  if (mic) mix.add(mic);
}

/**
 * Draws the meeting onto a canvas: the shared screen when someone shares, otherwise everyone's
 * video in a grid (a name tile for anyone with the camera off, a green frame on whoever speaks).
 */
class MeetingCanvas {
  readonly canvas = document.createElement("canvas");
  private ctx: CanvasRenderingContext2D;
  private videos = new Map<string, HTMLVideoElement>();
  private timer: ReturnType<typeof setInterval>;
  // Phones only play videos that are in the page: keep them in a tiny invisible box
  private box = document.createElement("div");

  constructor(private room: Room) {
    this.box.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none";
    document.body.appendChild(this.box);
    this.canvas.width = 1280;
    this.canvas.height = 720;
    this.ctx = this.canvas.getContext("2d")!;
    // A timer, not animation frames: it keeps drawing while the page is partly hidden
    this.timer = setInterval(() => this.draw(), 1000 / 25);
    this.draw();
  }

  private videoFor(track: Track): HTMLVideoElement {
    const key = track.mediaStreamTrack.id;
    let v = this.videos.get(key);
    if (!v) {
      v = document.createElement("video");
      v.muted = true;
      v.playsInline = true;
      v.autoplay = true;
      v.srcObject = new MediaStream([track.mediaStreamTrack]);
      this.box.appendChild(v);
      void v.play().catch(() => undefined);
      this.videos.set(key, v);
    }
    return v;
  }

  private tiles() {
    const people = [this.room.localParticipant, ...this.room.remoteParticipants.values()];
    const screens: Track[] = [];
    const cams: { name: string; track?: Track; speaking: boolean }[] = [];
    for (const p of people) {
      const sc = p.getTrackPublication(Track.Source.ScreenShare);
      if (sc?.track && !sc.isMuted) screens.push(sc.track);
      const cam = p.getTrackPublication(Track.Source.Camera);
      cams.push({ name: p.name || p.identity, track: cam?.track && !cam.isMuted ? cam.track : undefined, speaking: p.isSpeaking });
    }
    return { screens, cams };
  }

  private drawVideo(v: HTMLVideoElement, x: number, y: number, w: number, h: number, contain: boolean) {
    if (v.readyState < 2 || !v.videoWidth) return false;
    const vr = v.videoWidth / v.videoHeight;
    const r = w / h;
    let sw = v.videoWidth, sh = v.videoHeight, sx = 0, sy = 0;
    let dx = x, dy = y, dw = w, dh = h;
    if (contain) {
      if (vr > r) { dh = w / vr; dy = y + (h - dh) / 2; } else { dw = h * vr; dx = x + (w - dw) / 2; }
    } else if (vr > r) { sw = sh * r; sx = (v.videoWidth - sw) / 2; } else { sh = sw / r; sy = (v.videoHeight - sh) / 2; }
    this.ctx.drawImage(v, sx, sy, sw, sh, dx, dy, dw, dh);
    return true;
  }

  private label(text: string, x: number, y: number) {
    const c = this.ctx;
    c.font = "22px system-ui, sans-serif";
    c.direction = "rtl";
    const w = c.measureText(text).width + 16;
    c.fillStyle = "rgba(0,0,0,0.6)";
    c.fillRect(x, y - 30, w, 30);
    c.fillStyle = "#fff";
    c.textAlign = "left";
    c.direction = "ltr";
    c.fillText(text, x + 8, y - 8);
  }

  draw() {
    const c = this.ctx;
    const W = this.canvas.width, H = this.canvas.height;
    c.fillStyle = "#0f172a";
    c.fillRect(0, 0, W, H);
    const { screens, cams } = this.tiles();
    const used = new Set<string>();
    if (screens.length) {
      const v = this.videoFor(screens[0]);
      used.add(screens[0].mediaStreamTrack.id);
      this.drawVideo(v, 0, 0, W, H, true);
    } else {
      const n = Math.max(cams.length, 1);
      const cols = Math.ceil(Math.sqrt(n));
      const rows = Math.ceil(n / cols);
      const gap = 8;
      const cw = (W - gap * (cols + 1)) / cols, ch = (H - gap * (rows + 1)) / rows;
      cams.forEach((t, i) => {
        const x = gap + (i % cols) * (cw + gap), y = gap + Math.floor(i / cols) * (ch + gap);
        c.fillStyle = "#1e293b";
        c.fillRect(x, y, cw, ch);
        let shown = false;
        if (t.track) {
          used.add(t.track.mediaStreamTrack.id);
          shown = this.drawVideo(this.videoFor(t.track), x, y, cw, ch, false);
        }
        if (!shown) {
          c.fillStyle = "#cbd5e1";
          c.font = `bold ${Math.round(Math.min(cw, ch) / 5)}px system-ui, sans-serif`;
          c.textAlign = "center";
          c.textBaseline = "middle";
          c.fillText(t.name.trim().slice(0, 2), x + cw / 2, y + ch / 2);
          c.textBaseline = "alphabetic";
        }
        if (t.speaking) {
          c.strokeStyle = "#34d399";
          c.lineWidth = 6;
          c.strokeRect(x + 3, y + 3, cw - 6, ch - 6);
        }
        this.label(t.name, x + 8, y + ch - 8);
      });
    }
    // Forget the videos of people who left or turned their camera off
    for (const [key, v] of this.videos) {
      if (!used.has(key)) {
        v.srcObject = null;
        v.remove();
        this.videos.delete(key);
      }
    }
  }

  close() {
    clearInterval(this.timer);
    this.videos.forEach((v) => (v.srcObject = null));
    this.videos.clear();
    this.box.remove();
  }
}

function fileName(title: string, ext: string) {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}`;
  const safe = title.replace(/[\\/:*?"<>|]+/g, " ").trim() || "meeting";
  return `${safe} ${stamp}.${ext}`;
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  // Removed later: removing it at once can make the browser forget the file name
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 60_000);
}

export interface RecordedFile {
  blob: Blob;
  name: string;
}

/** Saves the file: the phone's share sheet (save to Files / Photos), else a normal download */
export async function saveRecording(file: RecordedFile): Promise<void> {
  const f = new File([file.blob], file.name, { type: file.blob.type });
  if (usesDrawnRecording() && navigator.canShare?.({ files: [f] })) {
    try {
      await navigator.share({ files: [f], title: file.name });
      return;
    } catch (e) {
      if ((e as Error).name === "AbortError") throw e;
    }
  }
  download(file.blob, file.name);
}

export function useLocalRecorder(title: string, onStopped: (result: { saved: boolean; discarded: boolean }) => void) {
  const room = useRoomContext();
  const [active, setActive] = useState(false);
  /** On phones, a finished recording waits for a tap to save it (the share sheet needs one) */
  const [ready, setReady] = useState<RecordedFile | null>(null);
  const stopRef = useRef<((discard?: boolean) => void) | null>(null);
  const leavingRef = useRef(false);
  const onStoppedRef = useRef(onStopped);
  onStoppedRef.current = onStopped;

  /** Must be called straight from a click: the browser asks which tab or screen to record */
  const start = useCallback(async () => {
    const drawn = usesDrawnRecording() ? new MeetingCanvas(room) : null;
    const screen = drawn
      ? drawn.canvas.captureStream(25)
      : await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: 30 },
          audio: false,
          // Chrome: suggest this tab first
          preferCurrentTab: true,
          selfBrowserSurface: "include",
        } as DisplayMediaStreamOptions);
    const mix = new AudioMix();
    void mix.ctx.resume().catch(() => undefined);
    collectAudio(room, mix);
    const onSub = (track: RemoteTrack) => {
      if (track.kind === Track.Kind.Audio) mix.add(track.mediaStreamTrack);
    };
    const onUnsub = (track: RemoteTrack) => {
      if (track.kind === Track.Kind.Audio) mix.remove(track.mediaStreamTrack);
    };
    // My microphone can be turned on or replaced during the recording
    const onLocal = () => collectAudio(room, mix);
    room.on(RoomEvent.TrackSubscribed, onSub).on(RoomEvent.TrackUnsubscribed, onUnsub).on(RoomEvent.LocalTrackPublished, onLocal);

    const stream = new MediaStream([...screen.getVideoTracks(), ...mix.dest.stream.getAudioTracks()]);
    const { mime, ext } = pickMime();
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 2_500_000 } : undefined);
    const chunks: Blob[] = [];
    let discard = false;
    leavingRef.current = false;
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = () => {
      room.off(RoomEvent.TrackSubscribed, onSub).off(RoomEvent.TrackUnsubscribed, onUnsub).off(RoomEvent.LocalTrackPublished, onLocal);
      screen.getTracks().forEach((t) => t.stop());
      drawn?.close();
      mix.close();
      stopRef.current = null;
      setActive(false);
      const saved = chunks.length > 0 && !discard;
      if (saved) {
        const file = { blob: new Blob(chunks, { type: recorder.mimeType || "video/webm" }), name: fileName(title, ext) };
        // After leaving the meeting there is nobody to tap "save": download right away
        if (drawn && !leavingRef.current) setReady(file);
        else download(file.blob, file.name);
      }
      onStoppedRef.current({ saved, discarded: discard });
    };
    // The browser's own "Stop sharing" button also ends the recording
    screen.getVideoTracks()[0]?.addEventListener("ended", () => {
      if (recorder.state !== "inactive") recorder.stop();
    });
    recorder.start(1000);
    stopRef.current = (drop) => {
      discard = !!drop;
      if (recorder.state !== "inactive") recorder.stop();
    };
    setActive(true);
  }, [room, title]);

  /** discard: throw away what was recorded (e.g. the server refused the recording) */
  const stop = useCallback((discard?: boolean) => stopRef.current?.(discard), []);

  // Leaving the meeting saves what was recorded so far
  useEffect(() => {
    const onLeave = () => {
      leavingRef.current = true;
      stopRef.current?.();
    };
    room.on(RoomEvent.Disconnected, onLeave);
    return () => {
      room.off(RoomEvent.Disconnected, onLeave);
    };
  }, [room]);
  useEffect(
    () => () => {
      leavingRef.current = true;
      stopRef.current?.();
    },
    [],
  );

  return { active, start, stop, ready, clearReady: () => setReady(null) };
}
