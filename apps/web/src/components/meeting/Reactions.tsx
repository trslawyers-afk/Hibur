"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useLocalParticipant, useParticipants, useRoomContext } from "@livekit/components-react";
import { RoomEvent, type Participant } from "livekit-client";
import { Hand, SmilePlus } from "lucide-react";
import { TOPIC, useBus, useSend } from "./bus";

export const REACTIONS = ["👍", "👏", "❤️", "😂", "😮", "🎉"] as const;

interface FloatingReaction {
  id: number;
  emoji: string;
  name: string;
  x: number;
}

/** Floating emoji reactions: send mine, show everyone's */
export function useReactions() {
  const { localParticipant } = useLocalParticipant();
  const send = useSend(TOPIC.reaction);
  const [items, setItems] = useState<FloatingReaction[]>([]);
  const nextId = useRef(0);
  const lastSent = useRef(0);

  const show = useCallback((emoji: string, name: string) => {
    const id = ++nextId.current;
    setItems((list) => [...list.slice(-30), { id, emoji, name, x: 5 + Math.random() * 30 }]);
    setTimeout(() => setItems((list) => list.filter((r) => r.id !== id)), 4_000);
  }, []);

  useBus<{ e: string }>(TOPIC.reaction, (msg, from) => {
    if ((REACTIONS as readonly string[]).includes(msg.e)) show(msg.e, from.name || from.identity);
  });

  const react = useCallback(
    (emoji: string) => {
      // A little throttling so nobody floods the room
      if (Date.now() - lastSent.current < 500) return;
      lastSent.current = Date.now();
      show(emoji, localParticipant.name || "");
      void send({ e: emoji }, { lossy: true });
    },
    [localParticipant, send, show],
  );

  return { items, react };
}

export function ReactionOverlay({ items }: { items: FloatingReaction[] }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden" aria-hidden="true">
      {items.map((r) => (
        <div
          key={r.id}
          className="reaction-float absolute bottom-4 flex flex-col items-center"
          style={{ insetInlineStart: `${r.x}%` }}
          data-testid="reaction"
        >
          <span className="text-4xl drop-shadow">{r.emoji}</span>
          {r.name && <span className="mt-1 max-w-32 truncate rounded bg-black/60 px-1.5 text-xs text-white">{r.name}</span>}
        </div>
      ))}
    </div>
  );
}

/** Raised hands, oldest first. Kept as a participant attribute set by the server. */
export function useRaisedHands(): Participant[] {
  const room = useRoomContext();
  const participants = useParticipants();
  const [, force] = useState(0);
  useEffect(() => {
    const on = () => force((n) => n + 1);
    room.on(RoomEvent.ParticipantAttributesChanged, on);
    return () => {
      room.off(RoomEvent.ParticipantAttributesChanged, on);
    };
  }, [room]);
  return participants
    .filter((p) => !!p.attributes?.hand)
    .sort((a, b) => Number(a.attributes.hand) - Number(b.attributes.hand));
}

export function ReactionPicker(props: {
  handRaised: boolean;
  onHand: () => void;
  onReact: (emoji: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations("room");
  return (
    <div
      className="absolute inset-x-2 bottom-full z-30 mb-2 flex flex-wrap items-center justify-center gap-1 rounded-2xl bg-slate-800 p-2 shadow-xl sm:inset-x-auto sm:left-1/2 sm:flex-nowrap sm:-translate-x-1/2"
      data-testid="reaction-picker"
    >
      {REACTIONS.map((e) => (
        <button
          key={e}
          type="button"
          className="rounded-lg p-1.5 text-2xl hover:bg-white/10"
          onClick={() => props.onReact(e)}
          data-testid={`react-${e}`}
        >
          {e}
        </button>
      ))}
      <button
        type="button"
        onClick={() => {
          props.onHand();
          props.onClose();
        }}
        className={`ms-1 flex items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-sm ${props.handRaised ? "bg-amber-400 text-black" : "bg-white/10 hover:bg-white/20"}`}
        data-testid="toggle-hand"
      >
        <Hand size={18} />
        {props.handRaised ? t("lowerHand") : t("raiseHand")}
      </button>
    </div>
  );
}

export { Hand, SmilePlus };
