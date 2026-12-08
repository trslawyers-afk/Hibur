"use client";

import { useEffect, useState } from "react";
import { Download, Share, X } from "lucide-react";

/** Chrome / Edge / Android: the browser's own "install app" prompt, kept for our button */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

type W = Window & {
  __hiburInstall?: InstallPromptEvent | null;
  Capacitor?: { isNativePlatform?: () => boolean };
  __TAURI_INTERNALS__?: unknown;
};

const INSTALL_EVENT = "hibur:installable";

/** Inside our Windows / Android / iOS apps the site is already an app */
function insideNativeApp(): boolean {
  const w = window as W;
  return !!w.Capacitor?.isNativePlatform?.() || !!w.__TAURI_INTERNALS__;
}

export function isInstalled(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: window-controls-overlay)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** Registers the service worker and remembers the install prompt. Rendered once, in the root layout. */
export function PwaSetup() {
  useEffect(() => {
    if (insideNativeApp()) return;
    if ("serviceWorker" in navigator && window.isSecureContext) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((e) => console.warn("service worker", e));
    }
    const onPrompt = (e: Event) => {
      e.preventDefault();
      (window as W).__hiburInstall = e as InstallPromptEvent;
      window.dispatchEvent(new Event(INSTALL_EVENT));
    };
    const onInstalled = () => {
      (window as W).__hiburInstall = null;
      window.dispatchEvent(new Event(INSTALL_EVENT));
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);
  return null;
}

function isIos(): boolean {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
}

/** "Install the app" button: the browser's prompt where there is one, short instructions on iPhone/iPad */
export function InstallAppButton(props: { label: string; iosTitle: string; iosSteps: string; close: string }) {
  const [mode, setMode] = useState<"none" | "prompt" | "ios">("none");
  const [showIos, setShowIos] = useState(false);

  useEffect(() => {
    if (insideNativeApp() || isInstalled()) return;
    const update = () => setMode((window as W).__hiburInstall ? "prompt" : isIos() ? "ios" : "none");
    update();
    window.addEventListener(INSTALL_EVENT, update);
    return () => window.removeEventListener(INSTALL_EVENT, update);
  }, []);

  if (mode === "none") return null;

  async function onClick() {
    if (mode === "ios") {
      setShowIos((v) => !v);
      return;
    }
    const ev = (window as W).__hiburInstall;
    if (!ev) return;
    await ev.prompt();
    const { outcome } = await ev.userChoice;
    if (outcome === "accepted") {
      (window as W).__hiburInstall = null;
      setMode("none");
    }
  }

  return (
    <span className="relative">
      <button
        type="button"
        onClick={onClick}
        className="inline-flex items-center gap-1 rounded-full border border-brand px-3 py-1 text-brand hover:bg-brand hover:text-white"
        data-testid="install-app"
      >
        <Download size={14} />
        {props.label}
      </button>
      {showIos && (
        <div
          className="absolute end-0 top-full z-50 mt-2 w-64 rounded-xl border bg-white p-3 text-sm text-slate-800 shadow-lg"
          data-testid="install-ios"
        >
          <div className="mb-1 flex items-center justify-between font-semibold">
            {props.iosTitle}
            <button type="button" onClick={() => setShowIos(false)} aria-label={props.close}>
              <X size={14} />
            </button>
          </div>
          <p className="flex flex-wrap items-center gap-1">
            {props.iosSteps.split("{share}")[0]}
            <Share size={14} className="inline" aria-hidden />
            {props.iosSteps.split("{share}")[1]}
          </p>
        </div>
      )}
    </span>
  );
}
