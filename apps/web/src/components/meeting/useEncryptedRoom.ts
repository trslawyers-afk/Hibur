"use client";

import { useEffect, useState } from "react";
import { ExternalE2EEKeyProvider, isE2EESupported, Room, type RoomOptions } from "livekit-client";

/**
 * End-to-end encrypted meeting: video and sound are encrypted in each participant's browser with
 * the meeting's key, so the video server (LiveKit) passes them on without being able to see or
 * hear them. The key is handed out by our server only to participants it admitted.
 * Returns null while getting ready; "unsupported" in a browser that cannot encrypt.
 */
export function useEncryptedRoom(key: string | null | undefined, options: RoomOptions, connectionId: string): Room | null | "unsupported" {
  const [state, setState] = useState<Room | null | "unsupported">(null);

  useEffect(() => {
    if (!key) return;
    if (!isE2EESupported()) {
      setState("unsupported");
      return;
    }
    let cancelled = false;
    // Each room needs its own worker (it holds that room's encryption state)
    const worker = new Worker(new URL("livekit-client/e2ee-worker", import.meta.url), { type: "module" });
    const keyProvider = new ExternalE2EEKeyProvider();
    const room = new Room({ ...options, encryption: { keyProvider, worker } });
    setState(null);
    (async () => {
      await keyProvider.setKey(key);
      await room.setE2EEEnabled(true);
      if (!cancelled) setState(room);
    })().catch((e) => {
      console.error("encryption setup failed", e);
      if (!cancelled) setState("unsupported");
    });
    return () => {
      cancelled = true;
      void room.disconnect().finally(() => worker.terminate());
    };
    // A new connection (e.g. moving to a breakout room) gets a new room and worker
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, connectionId]);

  return key ? state : null;
}
