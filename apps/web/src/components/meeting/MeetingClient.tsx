"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { LiveKitRoom } from "@livekit/components-react";
import "@livekit/components-styles";
import { DisconnectReason, type RoomOptions, VideoPresets } from "livekit-client";
import { PreJoin, type JoinChoices } from "./PreJoin";
import { RoomView } from "./RoomView";
import { Link } from "@/i18n/navigation";

export interface JoinInfo {
  token: string;
  serverUrl: string;
  identity: string;
  role: "host" | "cohost" | "participant";
  endsAt: string | null;
  title: string;
}

type Phase =
  | { kind: "prejoin" }
  | { kind: "room"; info: JoinInfo; choices: JoinChoices }
  | { kind: "left" }
  | { kind: "ended"; timeLimit: boolean };

export function MeetingClient(props: { meetingId: string; title: string; needsPassword: boolean; defaultName: string }) {
  const t = useTranslations("room");
  const [phase, setPhase] = useState<Phase>({ kind: "prejoin" });

  const roomOptions = useMemo<RoomOptions>(
    () => ({
      adaptiveStream: true,
      dynacast: true,
      videoCaptureDefaults: { resolution: VideoPresets.h720.resolution },
      publishDefaults: { simulcast: true },
    }),
    [],
  );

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
        {phase.kind === "ended" && phase.timeLimit && <p className="text-slate-600">{t("endedTimeLimit")}</p>}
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
  return (
    <LiveKitRoom
      serverUrl={info.serverUrl}
      token={info.token}
      connect
      audio={choices.audio ? (choices.audioDeviceId ? { deviceId: choices.audioDeviceId } : true) : false}
      video={choices.video ? (choices.videoDeviceId ? { deviceId: choices.videoDeviceId } : true) : false}
      options={roomOptions}
      data-lk-theme="default"
      className="meeting-root"
      onDisconnected={(reason) => {
        if (reason === DisconnectReason.ROOM_DELETED) {
          const timeLimit = !!info.endsAt && new Date(info.endsAt).getTime() <= Date.now() + 5_000;
          setPhase({ kind: "ended", timeLimit });
        } else if (reason === DisconnectReason.PARTICIPANT_REMOVED) {
          setPhase({ kind: "ended", timeLimit: false });
        } else {
          setPhase({ kind: "left" });
        }
      }}
    >
      <RoomView meetingId={props.meetingId} info={info} />
    </LiveKitRoom>
  );
}
