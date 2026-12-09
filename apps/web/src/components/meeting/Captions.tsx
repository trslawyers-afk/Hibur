"use client";

import { useEffect, useRef, useState } from "react";
import { useLocalParticipant } from "@livekit/components-react";
import { Track } from "livekit-client";
import { TOPIC, useBus, useSend } from "./bus";

/* Minimal typing for the browser speech API (not in TypeScript's DOM types everywhere) */
interface SpeechResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface SpeechEvent {
  resultIndex: number;
  results: ArrayLike<SpeechResult>;
}
interface Recognizer {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

function recognizerClass(): (new () => Recognizer) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => Recognizer; webkitSpeechRecognition?: new () => Recognizer };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const captionsSupported = () => recognizerClass() !== null;

/** Phones and tablets: their browsers can't turn speech into text while the call uses the microphone */
function touchOnly(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(pointer: coarse)").matches && !window.matchMedia("(any-pointer: fine)").matches;
}

/** Sends a short WAV clip of my speech to the server and gets the text back */
export type SpeechUpload = (wav: Blob) => Promise<string>;

const RATE = 16_000;

function wavFile(samples: Float32Array): Blob {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o: number, t: string) => [...t].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + samples.length * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true);
  v.setUint32(28, RATE * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, samples.length * 2, true);
  samples.forEach((x, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 0x7fff, true));
  return new Blob([buf], { type: "audio/wav" });
}

/**
 * Listens to my microphone and cuts my speech into short clips (a clip ends after a short pause,
 * or after 5 seconds, so captions keep up with someone who talks without stopping), so only
 * speech is sent, never silence.
 */
function listenForSpeech(track: MediaStreamTrack, onClip: (wav: Blob) => void): () => void {
  const ctx = new AudioContext();
  const resume = () => void ctx.resume().catch(() => undefined);
  resume();
  // Phones start sound only after a tap
  window.addEventListener("touchend", resume);
  window.addEventListener("click", resume);
  const src = ctx.createMediaStreamSource(new MediaStream([track]));
  const proc = ctx.createScriptProcessor(4096, 1, 1);
  const mute = ctx.createGain();
  mute.gain.value = 0;
  const step = ctx.sampleRate / RATE;
  let clip: number[] = [];
  let preroll: number[] = [];
  let talking = false;
  let quietMs = 0;
  let loudMs = 0;
  proc.onaudioprocess = (e) => {
    const input = e.inputBuffer.getChannelData(0);
    const ms = (input.length / ctx.sampleRate) * 1000;
    let sum = 0;
    for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
    const loud = Math.sqrt(sum / input.length) > 0.015;
    const down: number[] = [];
    for (let i = 0; i < input.length; i += step) down.push(input[Math.floor(i)]);
    if (!talking) {
      preroll = [...preroll, ...down].slice(-RATE * 0.4);
      if (loud) {
        talking = true;
        clip = [...preroll, ...down];
        quietMs = 0;
        loudMs = ms;
      }
      return;
    }
    clip.push(...down);
    if (loud) loudMs += ms;
    quietMs = loud ? 0 : quietMs + ms;
    const tooLong = clip.length >= RATE * 5;
    if (quietMs >= 600 || tooLong) {
      // A click or a cough is not speech
      if (loudMs >= 300) onClip(wavFile(Float32Array.from(clip)));
      talking = tooLong && loud;
      clip = talking ? [...down] : [];
      preroll = [];
      loudMs = 0;
      quietMs = 0;
    }
  };
  src.connect(proc);
  proc.connect(mute);
  mute.connect(ctx.destination);
  return () => {
    window.removeEventListener("touchend", resume);
    window.removeEventListener("click", resume);
    proc.onaudioprocess = null;
    src.disconnect();
    proc.disconnect();
    void ctx.close().catch(() => undefined);
  };
}

interface CaptionLine {
  identity: string;
  name: string;
  text: string;
  at: number;
  seq: number;
  /** Shown in my chosen language */
  translated?: boolean;
}

/** Reads other people's finished caption lines in my language */
export interface CaptionTranslation {
  to: string;
  translate: (text: string, to: string) => Promise<string>;
}

const MAX_CAPTION = 300;
const SHOW_FOR_MS = 7_000;
/** The longest a spoken clip may hold up the ones after it */
const CLIP_WAIT_MS = 8_000;

/**
 * Live captions. When the host turns them on, every participant's own browser turns their speech
 * into text (only while their microphone is on) and shares the text with the others.
 */
export function useCaptions(
  enabled: boolean,
  locale: string,
  onFinal?: (text: string) => void,
  upload?: SpeechUpload | null,
  translation?: CaptionTranslation | null,
) {
  const { localParticipant, isMicrophoneEnabled } = useLocalParticipant();
  const send = useSend(TOPIC.caption);
  const [lines, setLines] = useState<Record<string, CaptionLine>>({});
  const [problem, setProblem] = useState<"unsupported" | "blocked" | null>(null);
  const lastInterim = useRef(0);
  const finalCb = useRef(onFinal);
  finalCb.current = onFinal;
  const uploadRef = useRef(upload);
  uploadRef.current = upload;
  const hasUpload = !!upload;
  /** The browser's own speech recognition failed: use the server instead */
  const [browserFailed, setBrowserFailed] = useState(false);

  const seqRef = useRef(0);
  const translationRef = useRef(translation);
  translationRef.current = translation;

  function show(identity: string, name: string, text: string) {
    const seq = ++seqRef.current;
    setLines((l) => ({ ...l, [identity]: { identity, name, text: text.slice(-MAX_CAPTION), at: Date.now(), seq } }));
    return seq;
  }

  useBus<{ x: string; f?: number }>(TOPIC.caption, (msg, from) => {
    if (!enabled || typeof msg.x !== "string") return;
    const seq = show(from.identity, from.name || from.identity, msg.x);
    // A finished line: replace it with its translation (unless a newer line came meanwhile)
    const tr = translationRef.current;
    if (msg.f && tr) {
      tr.translate(msg.x, tr.to)
        .then((text) => {
          if (!text) return;
          setLines((l) => {
            const cur = l[from.identity];
            if (!cur || cur.seq !== seq) return l;
            return { ...l, [from.identity]: { ...cur, text: text.slice(-MAX_CAPTION), translated: true, at: Date.now() } };
          });
        })
        .catch(() => undefined);
    }
  });

  // Old lines fade out
  useEffect(() => {
    const id = setInterval(() => {
      setLines((l) => {
        const now = Date.now();
        const kept = Object.fromEntries(Object.entries(l).filter(([, v]) => now - v.at < SHOW_FOR_MS));
        return Object.keys(kept).length === Object.keys(l).length ? l : kept;
      });
    }, 1_000);
    return () => clearInterval(id);
  }, []);

  // My own speech -> text
  useEffect(() => {
    if (!enabled) {
      setLines({});
      return;
    }
    const Rec = recognizerClass();
    if (!isMicrophoneEnabled) return;

    // Phones (or a browser without speech recognition): clips of my speech go to the server
    if (hasUpload && (!Rec || browserFailed || touchOnly())) {
      const track = localParticipant.getTrackPublication(Track.Source.Microphone)?.track?.mediaStreamTrack;
      if (!track) return;
      setProblem(null);
      // Clips are turned into text side by side (a slow one does not hold up the rest), and shown
      // in the order they were spoken. A clip that takes too long is skipped, so captions stay in time.
      let sent = 0;
      let shown = 0;
      const ready = new Map<number, string>();
      const timers = new Set<number>();
      const flush = () => {
        while (ready.has(shown + 1)) {
          shown++;
          const text = ready.get(shown)!;
          ready.delete(shown);
          if (!text) continue;
          show(localParticipant.identity, localParticipant.name || "", text);
          void send({ x: text.slice(-MAX_CAPTION), f: 1 }, { lossy: false });
          finalCb.current?.(text);
        }
      };
      const done = (n: number, text: string) => {
        if (n <= shown || ready.has(n)) return;
        ready.set(n, text);
        flush();
      };
      const stop = listenForSpeech(track, (wav) => {
        const n = ++sent;
        void (uploadRef.current?.(wav) ?? Promise.resolve(""))
          .catch(() => "")
          .then((text) => done(n, (text ?? "").trim()));
        const timer = window.setTimeout(() => {
          timers.delete(timer);
          done(n, "");
        }, CLIP_WAIT_MS);
        timers.add(timer);
      });
      return () => {
        stop();
        timers.forEach((t) => window.clearTimeout(t));
      };
    }
    if (!Rec) {
      setProblem("unsupported");
      return;
    }
    let stopped = false;
    const rec = new Rec();
    rec.lang = locale === "he" ? "he-IL" : "en-US";
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      let text = "";
      let final = false;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        text += e.results[i][0].transcript;
        final = e.results[i].isFinal;
      }
      text = text.trim();
      if (!text) return;
      show(localParticipant.identity, localParticipant.name || "", text);
      // Interim guesses are sent at most 3 times a second and may be dropped; final text always arrives
      if (final || Date.now() - lastInterim.current > 300) {
        lastInterim.current = Date.now();
        void send({ x: text.slice(-MAX_CAPTION), ...(final ? { f: 1 } : {}) }, { lossy: !final });
      }
      if (final) finalCb.current?.(text);
    };
    rec.onerror = (e) => {
      if (["not-allowed", "service-not-allowed", "audio-capture", "network"].includes(e.error)) {
        stopped = true;
        if (hasUpload) setBrowserFailed(true);
        else if (e.error !== "network") setProblem("blocked");
      }
    };
    // The browser stops listening after a pause; keep going while captions are on
    rec.onend = () => {
      if (!stopped) setTimeout(() => !stopped && tryStart(), 250);
    };
    const tryStart = () => {
      try {
        rec.start();
      } catch {
        /* already started */
      }
    };
    setProblem(null);
    tryStart();
    return () => {
      stopped = true;
      rec.onend = null;
      rec.abort();
    };
  }, [enabled, isMicrophoneEnabled, locale, localParticipant, send, hasUpload, browserFailed]);

  return { lines: Object.values(lines).sort((a, b) => a.at - b.at), problem };
}

export function CaptionsOverlay({ lines }: { lines: CaptionLine[] }) {
  if (lines.length === 0) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex flex-col items-center gap-1 px-4" aria-live="polite" data-testid="captions">
      {lines.slice(-3).map((l) => (
        <p key={l.identity} className="max-w-3xl rounded-lg bg-black/75 px-3 py-1.5 text-center text-base text-white" dir="auto" data-translated={l.translated ? "1" : undefined}>
          <span className="font-semibold text-amber-300">{l.name}: </span>
          {l.translated && <span aria-hidden>🌐 </span>}
          {l.text}
        </p>
      ))}
    </div>
  );
}
