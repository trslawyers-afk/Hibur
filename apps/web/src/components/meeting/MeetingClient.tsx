"use client";

import { useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { LiveKitRoom } from "@livekit/components-react";
import "@livekit/components-styles";
import { DisconnectReason, type RoomOptions, VideoPresets } from "livekit-client";
import { PreJoin, type JoinChoices } from "./PreJoin";
import { RoomView } from "./RoomView";
import { Link } from "@/i18n/navigation";
import { resolveLivekitUrl } from "@/lib/livekit-url";
import { BrandingContext, brandStyle, type MeetingBranding } from "./branding-context";

export interface JoinInfo {
  token: string;
  serverUrl: string;
  identity: string;
  role: "host" | "cohost" | "participant";
  endsAt: string | null;
  title: string;
  /** False when the server has no recording storage (free hosted setup) */
  recordingAvailable?: boolean;
  serverCaptions?: boolean;
  /** Set while I am in a breakout room */
  breakout?: { id: string; name: string } | null;
}

type Phase =
  | { kind: "prejoin" }
  | { kind: "room"; info: JoinInfo; choices: JoinChoices }
  | { kind: "left" }
  | { kind: "ended"; reason: "time" | "removed" | "ended" };

export function MeetingClient(props: {
  meetingId: string;
  title: string;
  needsPassword: boolean;
  defaultName: string;
  branding?: MeetingBranding;
}) {
  const branding = props.branding ?? { color: null, logo: null };
  return (
    <BrandingContext.Provider value={branding}>
      <div style={brandStyle(branding)}>
        <MeetingPhases {...props} />
      </div>
    </BrandingContext.Provider>
  );
}

function MeetingPhases(props: { meetingId: string; title: string; needsPassword: boolean; defaultName: string }) {
  const t = useTranslations("room");
  const [phase, setPhase] = useState<Phase>({ kind: "prejoin" });
  /** True while moving between the main room and a breakout room (the old connection closes on purpose) */
  const switching = useRef(false);
  /** The connection that is current; events from an older one (before a move) are ignored */
  const activeToken = useRef<string | null>(null);

  const roomOptions = useMemo<RoomOptions>(
    () => ({
      adaptiveStream: true,
      dynacast: true,
      videoCaptureDefaults: { resolution: VideoPresets.h720.resolution },
      publishDefaults: { simulcast: true },
    }),
    [],
  );

  async function backToMain(from: JoinInfo) {
    const res = await fetch(`/api/meetings/${props.meetingId}/breakout`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${from.token}` },
      body: JSON.stringify({ action: "main" }),
    }).catch(() => null);
    if (res?.ok) {
      switching.current = true;
      const next = (await res.json()) as JoinInfo;
      setPhase((p) => (p.kind === "room" ? { kind: "room", info: next, choices: p.choices } : p));
    } else {
      setPhase({ kind: "ended", reason: "ended" });
    }
  }

  if (phase.kind === "prejoin") {
    return (
      <PreJoin
        meetingId={props.meetingId}
        title={props.title}
        needsPassword={props.needsPassword}
        defaultName={props.defaultName}
        onJoined={(info, choices) => setPhase({ kind: "room", info, choices })}
      />
    );
  }

  if (phase.kind === "left" || phase.kind === "ended") {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-4 text-center" data-testid="left-screen">
        <h1 className="text-2xl font-bold">{phase.kind === "left" ? t("leftTitle") : t("endedTitle")}</h1>
        {phase.kind === "ended" && phase.reason === "time" && <p className="text-slate-600">{t("endedTimeLimit")}</p>}
        {phase.kind === "ended" && phase.reason === "removed" && <p className="text-slate-600" data-testid="removed-text">{t("removed")}</p>}
        <div className="flex gap-3">
          {phase.kind === "left" && (
            <button className="btn-secondary" onClick={() => setPhase({ kind: "prejoin" })}>
              {t("rejoin")}
            </button>
          )}
          <Link href="/" className="btn-primary">
            {t("home")}
          </Link>
        </div>
      </main>
    );
  }

  const { info, choices } = phase;
  activeToken.current = info.token;
  return (
    <LiveKitRoom
      key={info.token}
      serverUrl={resolveLivekitUrl(info.serverUrl, window.location)}
      token={info.token}
      connect
      audio={choices.audio ? (choices.audioDeviceId ? { deviceId: choices.audioDeviceId } : true) : false}
      video={choices.video ? (choices.videoDeviceId ? { deviceId: choices.videoDeviceId } : true) : false}
      options={roomOptions}
      data-lk-theme="default"
      className="meeting-root"
      onConnected={() => {
        switching.current = false;
      }}
      onDisconnected={(reason) => {
        if (info.token !== activeToken.current) return;
        if (reason === DisconnectReason.ROOM_DELETED && info.breakout) {
          // A closed breakout room was removed before I moved: go back to the main room
          void backToMain(info);
          return;
        }
        if (reason === DisconnectReason.ROOM_DELETED) {
          const timeLimit = !!info.endsAt && new Date(info.endsAt).getTime() <= Date.now() + 5_000;
          setPhase({ kind: "ended", reason: timeLimit ? "time" : "ended" });
        } else if (reason === DisconnectReason.PARTICIPANT_REMOVED) {
          setPhase({ kind: "ended", reason: "removed" });
        } else {
          setPhase({ kind: "left" });
        }
      }}
    >
      <RoomView
        meetingId={props.meetingId}
        info={info}
        onSwitch={(next, media) => {
          switching.current = true;
          setPhase({ kind: "room", info: next, choices: { ...choices, audio: media.audio, video: media.video } });
        }}
        onEnded={() => setPhase({ kind: "ended", reason: "ended" })}
      />
    </LiveKitRoom>
  );
}
