"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useRoomContext } from "@livekit/components-react";
import { Dialog } from "./Dialog";
import type { RoomMetaClient } from "./hooks";

/**
 * When recording starts (or when joining a meeting that is being recorded), every participant
 * must actively agree or leave. The answer is stored on the server as proof of consent.
 */
export function RecordingConsent({
  meta,
  api,
  autoConsentFor,
}: {
  meta: RoomMetaClient;
  api: (path: string, body?: unknown) => Promise<unknown>;
  /** Recording id this participant started themselves (no need to ask) */
  autoConsentFor: string | null;
}) {
  const t = useTranslations("recording");
  const room = useRoomContext();
  const [answered, setAnswered] = useState<string | null>(null);
  const id = meta.recording ? (meta.recordingId ?? "unknown") : null;

  useEffect(() => {
    if (id && autoConsentFor === id && answered !== id) {
      setAnswered(id);
      api("consent", { type: "recording", granted: true, recordingId: id });
    }
  }, [id, autoConsentFor, answered, api]);

  if (!id || answered === id) return null;
  return (
    <Dialog
      title={t("consentTitle")}
      testId="consent-dialog"
      actions={
        <>
          <button
            className="btn-secondary"
            data-testid="consent-decline"
            onClick={async () => {
              await api("consent", { type: "recording", granted: false, recordingId: meta.recordingId });
              room.disconnect();
            }}
          >
            {t("leave")}
          </button>
          <button
            className="btn-primary"
            data-testid="consent-accept"
            onClick={() => {
              setAnswered(id);
              api("consent", { type: "recording", granted: true, recordingId: meta.recordingId });
            }}
          >
            {t("agree")}
          </button>
        </>
      }
    >
      {t("consentText")}
    </Dialog>
  );
}
