"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRoomContext } from "@livekit/components-react";
import { RoomEvent, Track, type RemoteTrack, type Room } from "livekit-client";

/**
 * Recording on the host's own computer: free, with no storage and no time limit.
 * The picture is this meeting tab (the browser asks which tab, with this one suggested),
 * and the sound is everyone's voice mixed together (the remote participants and my microphone).
 * When it stops, the file is saved to the computer's Downloads folder.
 */

export function localRecordingSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof MediaRecorder !== "undefined" &&
    !!navigator.mediaDevices &&
    "getDisplayMedia" in navigator.mediaDevices
  );
}

function pickMime(): { mime: string; ext: string } {
  const options = [
    { mime: "video/mp4;codecs=avc1,mp4a.40.2", ext: "mp4" },
    { mime: "video/webm;codecs=vp9,opus", ext: "webm" },
    { mime: "video/webm;codecs=vp8,opus", ext: "webm" },
    { mime: "video/webm", ext: "webm" },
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

export function useLocalRecorder(title: string, onStopped: (result: { saved: boolean; discarded: boolean }) => void) {
  const room = useRoomContext();
  const [active, setActive] = useState(false);
  const stopRef = useRef<((discard?: boolean) => void) | null>(null);
  const onStoppedRef = useRef(onStopped);
  onStoppedRef.current = onStopped;

  /** Must be called straight from a click: the browser asks which tab or screen to record */
  const start = useCallback(async () => {
    const screen = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: 30 },
      audio: false,
      // Chrome: suggest this tab first
      preferCurrentTab: true,
      selfBrowserSurface: "include",
    } as DisplayMediaStreamOptions);
    const mix = new AudioMix();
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
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = () => {
      room.off(RoomEvent.TrackSubscribed, onSub).off(RoomEvent.TrackUnsubscribed, onUnsub).off(RoomEvent.LocalTrackPublished, onLocal);
      screen.getTracks().forEach((t) => t.stop());
      mix.close();
      stopRef.current = null;
      setActive(false);
      const saved = chunks.length > 0 && !discard;
      if (saved) download(new Blob(chunks, { type: recorder.mimeType || "video/webm" }), fileName(title, ext));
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
    const onLeave = () => stopRef.current?.();
    room.on(RoomEvent.Disconnected, onLeave);
    return () => {
      room.off(RoomEvent.Disconnected, onLeave);
    };
  }, [room]);
  useEffect(() => () => stopRef.current?.(), []);

  return { active, start, stop };
}
