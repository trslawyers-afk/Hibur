"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useLocalParticipant } from "@livekit/components-react";
import { type LocalVideoTrack, Track } from "livekit-client";
import { Ban, ImagePlus, Trash2, X } from "lucide-react";

/** What the user chose; remembered in this browser */
export type BackgroundChoice =
  | { mode: "none" }
  | { mode: "blur"; strength: "light" | "strong" }
  | { mode: "image"; src: string };

export const PRESET_BACKGROUNDS = ["office", "studio", "teal", "sunset", "forest", "night"].map((n) => `/backgrounds/${n}.jpg`);
const STORAGE_KEY = "hibur.background";
const UPLOAD_KEY = "hibur.background.upload";

function load(): BackgroundChoice {
  try {
    const c = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "");
    if (c?.mode === "blur" || c?.mode === "image") return c;
  } catch {
    /* ignore */
  }
  return { mode: "none" };
}

/** Lazy-loaded so the (large) video-effects code is only downloaded by people who use it */
const loadProcessors = () => import("@livekit/track-processors");
type Processor = Awaited<ReturnType<typeof loadProcessors>>["BackgroundProcessorWrapper"]["prototype"];

/**
 * Applies the saved background to my camera whenever it is published
 * (also after turning the camera off and on, and after moving to a breakout room).
 */
export function useBackgroundEffect() {
  const { localParticipant, cameraTrack } = useLocalParticipant();
  const [choice, setChoiceState] = useState<BackgroundChoice>({ mode: "none" });
  const [supported, setSupported] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const processor = useRef<Processor | null>(null);
  const processorTrack = useRef<LocalVideoTrack | null>(null);

  useEffect(() => {
    setChoiceState(load());
    loadProcessors()
      .then((m) => setSupported(m.supportsBackgroundProcessors()))
      .catch(() => setSupported(false));
  }, []);

  const track = cameraTrack?.track as LocalVideoTrack | undefined;

  useEffect(() => {
    if (!track || track.source !== Track.Source.Camera || supported === false) return;
    let cancelled = false;
    (async () => {
      setBusy(true);
      try {
        const m = await loadProcessors();
        if (!m.supportsBackgroundProcessors() || cancelled) return;
        const opts =
          choice.mode === "blur"
            ? ({ mode: "background-blur", blurRadius: choice.strength === "strong" ? 25 : 10 } as const)
            : choice.mode === "image"
              ? ({ mode: "virtual-background", imagePath: choice.src } as const)
              : ({ mode: "disabled" } as const);
        if (processorTrack.current !== track) {
          processor.current = null;
          processorTrack.current = track;
        }
        if (choice.mode === "none") {
          if (processor.current) await processor.current.switchTo(opts);
          return;
        }
        if (!processor.current) {
          const p = m.BackgroundProcessor({
            ...opts,
            // Served from our own site (copied at build time), not from a third-party CDN
            assetPaths: {
              tasksVisionFileSet: `${window.location.origin}/mediapipe`,
              modelAssetPath: `${window.location.origin}/mediapipe/selfie_segmenter.tflite`,
            },
          });
          await track.setProcessor(p);
          processor.current = p;
        } else {
          await processor.current.switchTo(opts);
        }
      } catch (e) {
        console.warn("background effect failed", e);
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [track, choice, supported, localParticipant]);

  const setChoice = useCallback((c: BackgroundChoice) => {
    setChoiceState(c);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(c));
    } catch {
      /* storage full: still applied for this meeting */
    }
  }, []);

  return { choice, setChoice, supported, busy, cameraOn: !!track };
}

/** Shrinks an uploaded photo so it is quick to process and fits in browser storage */
async function resizeImage(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1280 / bitmap.width, 720 / bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

export function BackgroundPanel(props: {
  effect: ReturnType<typeof useBackgroundEffect>;
  onClose: () => void;
}) {
  const t = useTranslations("background");
  const tc = useTranslations("chat");
  const { choice, setChoice, supported, busy, cameraOn } = props.effect;
  const [uploaded, setUploaded] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setUploaded(localStorage.getItem(UPLOAD_KEY));
  }, []);

  async function onFile(file: File | undefined) {
    setError(null);
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 15_000_000) {
      setError(t("badImage"));
      return;
    }
    try {
      const src = await resizeImage(file);
      setUploaded(src);
      try {
        localStorage.setItem(UPLOAD_KEY, src);
      } catch {
        /* too big to remember; still used now */
      }
      setChoice({ mode: "image", src });
    } catch {
      setError(t("badImage"));
    }
  }

  const isSel = (c: BackgroundChoice) => JSON.stringify(c) === JSON.stringify(choice);
  const ring = (sel: boolean) => (sel ? "ring-4 ring-brand" : "ring-1 ring-slate-300 hover:ring-slate-400");

  return (
    <aside className="flex h-full w-full flex-col bg-white text-slate-900 sm:w-80" data-testid="background-panel">
      <div className="flex items-center justify-between border-b p-3">
        <h2 className="font-semibold">{t("title")}</h2>
        <button onClick={props.onClose} aria-label={tc("close")} className="rounded p-1 hover:bg-slate-100">
          <X size={18} />
        </button>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-3 text-sm">
        {supported === false && <p className="rounded-lg bg-amber-100 p-2 text-amber-900">{t("unsupported")}</p>}
        {!cameraOn && <p className="rounded-lg bg-slate-100 p-2 text-slate-700">{t("cameraOff")}</p>}
        {busy && <p className="text-slate-500">{t("loading")}</p>}

        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            className={`flex aspect-video flex-col items-center justify-center gap-1 rounded-lg bg-slate-50 text-xs ${ring(isSel({ mode: "none" }))}`}
            onClick={() => setChoice({ mode: "none" })}
            data-testid="bg-none"
          >
            <Ban size={18} />
            {t("none")}
          </button>
          <button
            type="button"
            className={`flex aspect-video items-center justify-center rounded-lg bg-gradient-to-br from-slate-300 to-slate-500 text-xs text-white ${ring(isSel({ mode: "blur", strength: "light" }))}`}
            onClick={() => setChoice({ mode: "blur", strength: "light" })}
            disabled={supported === false}
            data-testid="bg-blur-light"
          >
            {t("blurLight")}
          </button>
          <button
            type="button"
            className={`flex aspect-video items-center justify-center rounded-lg bg-gradient-to-br from-slate-400 to-slate-700 text-xs text-white ${ring(isSel({ mode: "blur", strength: "strong" }))}`}
            onClick={() => setChoice({ mode: "blur", strength: "strong" })}
            disabled={supported === false}
            data-testid="bg-blur-strong"
          >
            {t("blurStrong")}
          </button>
        </div>

        <div>
          <h3 className="mb-2 font-medium">{t("images")}</h3>
          <div className="grid grid-cols-3 gap-2">
            {PRESET_BACKGROUNDS.map((src) => (
              <button
                key={src}
                type="button"
                className={`aspect-video overflow-hidden rounded-lg ${ring(isSel({ mode: "image", src }))}`}
                onClick={() => setChoice({ mode: "image", src })}
                disabled={supported === false}
                data-testid="bg-preset"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt="" className="h-full w-full object-cover" />
              </button>
            ))}
            {uploaded && (
              <div className="relative">
                <button
                  type="button"
                  className={`aspect-video w-full overflow-hidden rounded-lg ${ring(isSel({ mode: "image", src: uploaded }))}`}
                  onClick={() => setChoice({ mode: "image", src: uploaded })}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={uploaded} alt="" className="h-full w-full object-cover" />
                </button>
                <button
                  type="button"
                  className="absolute -end-1 -top-1 rounded-full bg-white p-1 shadow"
                  aria-label={t("removeImage")}
                  onClick={() => {
                    localStorage.removeItem(UPLOAD_KEY);
                    if (choice.mode === "image" && choice.src === uploaded) setChoice({ mode: "none" });
                    setUploaded(null);
                  }}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          className="btn-secondary w-full"
          onClick={() => fileInput.current?.click()}
          disabled={supported === false}
          data-testid="bg-upload"
        >
          <ImagePlus size={18} />
          {t("upload")}
        </button>
        <input ref={fileInput} type="file" accept="image/*" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
        {error && <p className="text-red-600">{error}</p>}
        <p className="text-xs text-slate-500">{t("privacyNote")}</p>
      </div>
    </aside>
  );
}
