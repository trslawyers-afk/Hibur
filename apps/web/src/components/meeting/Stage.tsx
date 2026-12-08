"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  CarouselLayout,
  FocusLayout,
  FocusLayoutContainer,
  ParticipantTile,
  TrackLoop,
  useGridLayout,
  usePagination,
  useSwipe,
  useEnsureTrackRef,
  useParticipantAttributes,
  useSpeakingParticipants,
  VideoTrack,
  isTrackReference,
  type TrackReferenceOrPlaceholder,
} from "@livekit/components-react";

export type LayoutMode = "gallery" | "speaker";

/**
 * How many videos fit on one page. Phones get 4 (2×2) or 6 (2×3) at once, instead of
 * 2 per page, so nobody is hidden on another page until they speak.
 */
const GALLERY_LAYOUTS = [
  { columns: 1, rows: 1 },
  { columns: 1, rows: 2, orientation: "portrait" as const },
  { columns: 2, rows: 1, orientation: "landscape" as const },
  { columns: 2, rows: 2, minWidth: 280 },
  { columns: 2, rows: 3, minWidth: 280, orientation: "portrait" as const },
  { columns: 3, rows: 2, minWidth: 560, orientation: "landscape" as const },
  { columns: 3, rows: 3, minWidth: 700 },
  { columns: 4, rows: 4, minWidth: 960 },
  { columns: 5, rows: 5, minWidth: 1100 },
];

/** Same as LiveKit's grid, with layouts that suit phones */
function Gallery({ tracks }: { tracks: TrackReferenceOrPlaceholder[] }) {
  const gridEl = useRef<HTMLDivElement>(null) as RefObject<HTMLDivElement>;
  const { layout } = useGridLayout(gridEl, tracks.length, { gridLayouts: GALLERY_LAYOUTS });
  const pagination = usePagination(layout.maxTiles, tracks);
  useSwipe(gridEl, { onLeftSwipe: pagination.nextPage, onRightSwipe: pagination.prevPage });
  const pages = pagination.totalPageCount;
  return (
    <div ref={gridEl} className="lk-grid-layout relative h-full" data-lk-pagination={pagination.totalPageCount > 1} data-testid="gallery">
      <TrackLoop tracks={pagination.tracks}>
        <Tile />
      </TrackLoop>
      {pages > 1 && (
        <div className="absolute inset-x-0 bottom-1 z-10 flex items-center justify-center gap-2" dir="ltr" data-testid="gallery-pages">
          <button type="button" onClick={pagination.prevPage} className="rounded-full bg-black/60 p-1" aria-label="previous">
            <ChevronLeft size={16} />
          </button>
          {Array.from({ length: pages }, (_, i) => (
            <span key={i} className={`h-2 w-2 rounded-full ${i + 1 === pagination.currentPage ? "bg-white" : "bg-white/40"}`} />
          ))}
          <button type="button" onClick={pagination.nextPage} className="rounded-full bg-black/60 p-1" aria-label="next">
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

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
    return <Gallery tracks={[...screenTracks, ...cameraTracks]} />;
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
