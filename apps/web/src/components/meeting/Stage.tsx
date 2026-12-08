"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CarouselLayout,
  FocusLayout,
  FocusLayoutContainer,
  GridLayout,
  ParticipantTile,
  useEnsureTrackRef,
  useParticipantAttributes,
  useSpeakingParticipants,
  VideoTrack,
  isTrackReference,
  type TrackReferenceOrPlaceholder,
} from "@livekit/components-react";

export type LayoutMode = "gallery" | "speaker";

/** A participant tile with a raised-hand badge */
function Tile() {
  const ref = useEnsureTrackRef();
  const { attributes } = useParticipantAttributes({ participant: ref.participant });
  const hand = !!attributes?.hand && ref.source !== "screen_share";
  return (
    // Fixed to its grid cell: a tall phone video must never grow over the next tile
    <div className="relative h-full min-h-0 w-full min-w-0 overflow-hidden">
      <ParticipantTile className="h-full w-full" />
      {hand && (
        <span className="absolute end-2 top-2 z-10 rounded-full bg-amber-400 px-2 py-1 text-lg leading-none shadow" data-testid="hand-badge">
          ✋
        </span>
      )}
    </div>
  );
}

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
        <Tile />
      </GridLayout>
    );
  }

  // Presenter view: while someone shares their screen, their camera floats over the shared screen
  const presenterCam =
    focus.source === "screen_share"
      ? cameraTracks.find((t) => t.participant.identity === focus.participant.identity && isTrackReference(t) && !t.publication.isMuted)
      : undefined;
  const others = [...screenTracks.slice(1), ...cameraTracks].filter((t) => t !== focus && t !== presenterCam);
  return (
    <FocusLayoutContainer className="h-full" data-testid="speaker-layout">
      {others.length > 0 && (
        <CarouselLayout tracks={others}>
          <Tile />
        </CarouselLayout>
      )}
      <div className="relative h-full min-h-0 min-w-0">
        <FocusLayout trackRef={focus} className="h-full" />
        {presenterCam && isTrackReference(presenterCam) && <PresenterBubble trackRef={presenterCam} />}
      </div>
    </FocusLayoutContainer>
  );
}

/** The presenter's face in a small circle; click to make it smaller or bigger */
function PresenterBubble({ trackRef }: { trackRef: Parameters<typeof VideoTrack>[0]["trackRef"] }) {
  const [small, setSmall] = useState(false);
  const size = small ? "h-16 w-16" : "h-28 w-28 sm:h-36 sm:w-36";
  return (
    <button
      type="button"
      onClick={() => setSmall((v) => !v)}
      className={`absolute bottom-3 end-3 z-10 overflow-hidden rounded-full border-2 border-white/80 bg-black shadow-xl transition-all ${size}`}
      title={trackRef?.participant.name || ""}
      data-testid="presenter-bubble"
    >
      <VideoTrack trackRef={trackRef} className="h-full w-full object-cover" />
    </button>
  );
}
