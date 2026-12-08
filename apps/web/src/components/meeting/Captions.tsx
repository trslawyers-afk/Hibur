"use client";

import { useEffect, useRef, useState } from "react";
import { useLocalParticipant } from "@livekit/components-react";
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

interface CaptionLine {
  identity: string;
  name: string;
  text: string;
  at: number;
}

const MAX_CAPTION = 300;
const SHOW_FOR_MS = 7_000;

/**
 * Live captions. When the host turns them on, every participant's own browser turns their speech
 * into text (only while their microphone is on) and shares the text with the others.
 */
export function useCaptions(enabled: boolean, locale: string, onFinal?: (text: string) => void) {
  const { localParticipant, isMicrophoneEnabled } = useLocalParticipant();
  const send = useSend(TOPIC.caption);
  const [lines, setLines] = useState<Record<string, CaptionLine>>({});
  const [problem, setProblem] = useState<"unsupported" | "blocked" | null>(null);
  const lastInterim = useRef(0);
  const finalCb = useRef(onFinal);
  finalCb.current = onFinal;

  function show(identity: string, name: string, text: string) {
    setLines((l) => ({ ...l, [identity]: { identity, name, text: text.slice(-MAX_CAPTION), at: Date.now() } }));
  }

  useBus<{ x: string }>(TOPIC.caption, (msg, from) => {
    if (enabled && typeof msg.x === "string") show(from.identity, from.name || from.identity, msg.x);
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
    if (!Rec) {
      setProblem("unsupported");
      return;
    }
    if (!isMicrophoneEnabled) return;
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
        void send({ x: text.slice(-MAX_CAPTION) }, { lossy: !final });
      }
      if (final) finalCb.current?.(text);
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        stopped = true;
        setProblem("blocked");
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
  }, [enabled, isMicrophoneEnabled, locale, localParticipant, send]);

  return { lines: Object.values(lines).sort((a, b) => a.at - b.at), problem };
}

export function CaptionsOverlay({ lines }: { lines: CaptionLine[] }) {
  if (lines.length === 0) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex flex-col items-center gap-1 px-4" aria-live="polite" data-testid="captions">
      {lines.slice(-3).map((l) => (
        <p key={l.identity} className="max-w-3xl rounded-lg bg-black/75 px-3 py-1.5 text-center text-base text-white">
          <span className="font-semibold text-amber-300">{l.name}: </span>
          {l.text}
        </p>
      ))}
    </div>
  );
}
