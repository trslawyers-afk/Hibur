"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Mic, MicOff, Video, VideoOff } from "lucide-react";
import type { JoinInfo } from "./MeetingClient";
import { BrandLogo } from "./branding-context";

export interface JoinChoices {
  audio: boolean;
  video: boolean;
  audioDeviceId?: string;
  videoDeviceId?: string;
}

const NAME_KEY = "hibur.displayName";

export function PreJoin(props: {
  meetingId: string;
  title: string;
  needsPassword: boolean;
  defaultName: string;
  onJoined: (info: JoinInfo, choices: JoinChoices) => void;
}) {
  const t = useTranslations("prejoin");
  const [name, setName] = useState(props.defaultName);
  const [password, setPassword] = useState("");
  const [video, setVideo] = useState(true);
  const [audio, setAudio] = useState(true);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [permissionError, setPermissionError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState<{ requestId: string; secret: string } | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (!props.defaultName) setName(localStorage.getItem(NAME_KEY) ?? "");
  }, [props.defaultName]);

  // Camera preview
  useEffect(() => {
    let cancelled = false;
    let s: MediaStream | null = null;
    if (video) {
      navigator.mediaDevices
        ?.getUserMedia({ video: true })
        .then((ms) => {
          if (cancelled) return ms.getTracks().forEach((tr) => tr.stop());
          s = ms;
          setStream(ms);
          setPermissionError(false);
        })
        .catch(() => setPermissionError(true));
    }
    return () => {
      cancelled = true;
      s?.getTracks().forEach((tr) => tr.stop());
      setStream(null);
    };
  }, [video]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = stream;
  }, [stream]);

  async function join(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError(t("errors.invalid"));
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/meetings/${props.meetingId}/join`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: name.trim(), password: password || undefined }),
    }).catch(() => null);
    setBusy(false);
    if (!res) return setError(t("errors.livekit_unavailable"));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const key = ["not_found", "bad_password", "meeting_full", "meeting_time_over", "livekit_unavailable", "rate_limited", "invalid", "denied", "expired", "locked"].includes(
        data.error,
      )
        ? data.error
        : "livekit_unavailable";
      return setError(t(`errors.${key}`));
    }
    localStorage.setItem(NAME_KEY, name.trim());
    if (data.waiting) {
      setWaiting({ requestId: data.requestId, secret: data.secret });
      return;
    }
    stream?.getTracks().forEach((tr) => tr.stop());
    props.onJoined(data as JoinInfo, { audio, video });
  }

  // Waiting room: poll until a host admits or denies us
  useEffect(() => {
    if (!waiting) return;
    let stopped = false;
    const tick = async () => {
      if (stopped) return;
      const res = await fetch(`/api/meetings/${props.meetingId}/waiting/${waiting.requestId}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ secret: waiting.secret }),
      }).catch(() => null);
      const data = res ? await res.json().catch(() => null) : null;
      if (stopped) return;
      if (data?.status === "admitted") {
        stream?.getTracks().forEach((tr) => tr.stop());
        props.onJoined(data.info as JoinInfo, { audio, video });
        return;
      }
      if (data?.status === "denied" || data?.status === "expired" || data?.status === "error") {
        setWaiting(null);
        setError(t(data.status === "denied" ? "errors.denied" : data.status === "error" ? `errors.${data.error}` : "errors.expired"));
        return;
      }
      setTimeout(tick, 2000);
    };
    tick();
    return () => {
      stopped = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting]);

  if (waiting) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-slate-900 p-4">
        <div className="card flex max-w-md flex-col items-center gap-4 text-center" data-testid="waiting-screen">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-brand border-t-transparent" aria-hidden />
          <BrandLogo className="max-h-14 max-w-48 object-contain" />
          <h1 className="text-xl font-bold">{t("waitingTitle")}</h1>
          <p className="text-slate-600">{t("waitingText", { title: props.title })}</p>
          <button className="btn-secondary" onClick={() => setWaiting(null)}>
            {t("cancel")}
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-900 p-4">
      <form onSubmit={join} className="grid w-full max-w-4xl gap-6 rounded-2xl bg-white p-6 shadow-xl md:grid-cols-2">
        <div className="relative aspect-video overflow-hidden rounded-xl bg-slate-800">
          {video && stream ? (
            <video ref={videoRef} autoPlay muted playsInline className="h-full w-full -scale-x-100 object-cover" />
          ) : (
            <div className="flex h-full items-center justify-center text-slate-300">{t("noCamera")}</div>
          )}
          <div className="absolute inset-x-0 bottom-3 flex justify-center gap-3">
            <button
              type="button"
              onClick={() => setAudio((a) => !a)}
              className={`rounded-full p-3 ${audio ? "bg-white/90 text-slate-900" : "bg-red-600 text-white"}`}
              aria-label={t("microphone")}
              aria-pressed={audio}
            >
              {audio ? <Mic size={20} /> : <MicOff size={20} />}
            </button>
            <button
              type="button"
              onClick={() => setVideo((v) => !v)}
              className={`rounded-full p-3 ${video ? "bg-white/90 text-slate-900" : "bg-red-600 text-white"}`}
              aria-label={t("camera")}
              aria-pressed={video}
            >
              {video ? <Video size={20} /> : <VideoOff size={20} />}
            </button>
          </div>
        </div>
        <div className="flex flex-col justify-center gap-4">
          <div>
            <BrandLogo className="mb-2 max-h-14 max-w-48 object-contain" />
            <p className="text-sm text-slate-500">{t("title")}</p>
            <h1 className="text-2xl font-bold" data-testid="meeting-title">{props.title}</h1>
          </div>
          <label className="flex flex-col gap-1 text-sm">
            {t("yourName")}
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required data-testid="display-name" />
          </label>
          {props.needsPassword && (
            <label className="flex flex-col gap-1 text-sm">
              {t("password")}
              <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} dir="ltr" data-testid="meeting-password" />
            </label>
          )}
          {permissionError && <p className="text-sm text-amber-700">{t("permissionDenied")}</p>}
          {error && (
            <p className="rounded-md bg-red-50 p-2 text-sm text-red-700" role="alert" data-testid="join-error">
              {error}
            </p>
          )}
          <button className="btn-primary py-3 text-lg" disabled={busy} data-testid="join-button">
            {busy ? t("joining") : t("join")}
          </button>
        </div>
      </form>
    </main>
  );
}
