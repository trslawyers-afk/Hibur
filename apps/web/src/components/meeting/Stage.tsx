"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CarouselLayout,
  FocusLayout,
  FocusLayoutContainer,
  GridLayout,
  ParticipantTile,
  useSpeakingParticipants,
  type TrackReferenceOrPlaceholder,
} from "@livekit/components-react";

export type LayoutMode = "gallery" | "speaker";

export function Stage({
  layout,
  cameraTracks,
  screenTracks,
  localIdentity,
}: {
  layout: LayoutMode;
  cameraTracks: TrackReferenceOrPlaceholder[];
  screenTracks: TrackReferenceOrPlaceholder[];
  localIdentity: string;
}) {
  const speaking = useSpeakingParticipants();
  const [lastSpeaker, setLastSpeaker] = useState<string | null>(null);

  useEffect(() => {
    const remote = speaking.find((p) => p.identity !== localIdentity);
    if (remote) setLastSpeaker(remote.identity);
  }, [speaking, localIdentity]);

  const focus = useMemo<TrackReferenceOrPlaceholder | undefined>(() => {
    if (screenTracks.length > 0) return screenTracks[0];
    const bySpeaker = lastSpeaker && cameraTracks.find((t) => t.participant.identity === lastSpeaker);
    if (bySpeaker) return bySpeaker;
    return cameraTracks.find((t) => t.participant.identity !== localIdentity) ?? cameraTracks[0];
  }, [screenTracks, cameraTracks, lastSpeaker, localIdentity]);

  // Screen sharing always switches to the focus layout so the shared screen is large.
  const effective: LayoutMode = screenTracks.length > 0 ? "speaker" : layout;

  if (effective === "gallery" || !focus) {
    return (
      <GridLayout tracks={[...screenTracks, ...cameraTracks]} className="h-full" data-testid="gallery">
        <ParticipantTile />
      </GridLayout>
    );
  }

  const others = [...screenTracks.slice(1), ...cameraTracks].filter((t) => t !== focus);
  return (
    <FocusLayoutContainer className="h-full" data-testid="speaker-layout">
      {others.length > 0 && (
        <CarouselLayout tracks={others}>
          <ParticipantTile />
        </CarouselLayout>
      )}
      <FocusLayout trackRef={focus} />
    </FocusLayoutContainer>
  );
}
