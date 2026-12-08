"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useConnectionState, useLocalParticipant, useParticipants, useRoomContext } from "@livekit/components-react";
import { ConnectionState } from "livekit-client";
import { Download, Eraser, Trash2, Undo2, X } from "lucide-react";
import { TOPIC, isModParticipant, isStateKeeper, useBus, useSend } from "./bus";
import {
  applySegment,
  applyUndo,
  BOARD_COLORS,
  type BoardMessage,
  ERASER,
  parseBoard,
  roundCoord,
  type Stroke,
} from "./whiteboard-model";

/**
 * Whiteboard state for the whole meeting. Lives as long as the room view, so drawings
 * made while my board is closed are there when I open it.
 */
export function useWhiteboard() {
  const room = useRoomContext();
  const { localParticipant } = useLocalParticipant();
  const participants = useParticipants();
  const connection = useConnectionState();
  const send = useSend(TOPIC.whiteboard);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [open, setOpen] = useState(false);
  /** Someone drew while my board was closed */
  const [unseen, setUnseen] = useState(false);
  const sharedOpen = useRef(false);
  const synced = useRef(false);
  const strokesRef = useRef(strokes);
  strokesRef.current = strokes;
  const openRef = useRef(open);
  openRef.current = open;
  const participantsRef = useRef(participants);
  participantsRef.current = participants;

  useBus<BoardMessage>(TOPIC.whiteboard, (msg, from) => {
    switch (msg.t) {
      case "seg":
        setStrokes((s) => applySegment(s, from.identity, msg));
        if (!openRef.current) setUnseen(true);
        break;
      case "undo":
        setStrokes((s) => applyUndo(s, from.identity, msg.id));
        break;
      case "clear":
        if (isModParticipant(from)) setStrokes([]);
        break;
      case "open":
        if (isModParticipant(from)) {
          sharedOpen.current = true;
          setOpen(true);
        }
        break;
      case "close":
        if (isModParticipant(from)) {
          sharedOpen.current = false;
          setOpen(false);
        }
        break;
      case "req":
        // A late joiner asks for the board; exactly one participant answers
        if (isStateKeeper(localParticipant, participantsRef.current, from.identity)) {
          void localParticipant.sendText(JSON.stringify({ strokes: strokesRef.current, open: sharedOpen.current }), {
            topic: TOPIC.whiteboardSync,
            destinationIdentities: [from.identity],
          });
        }
        break;
    }
  });

  // Receive the board when I join late
  useEffect(() => {
    room.registerTextStreamHandler(TOPIC.whiteboardSync, async (reader) => {
      const text = await reader.readAll();
      if (synced.current) return;
      try {
        const data = JSON.parse(text);
        const board = parseBoard(data.strokes);
        if (!board) return;
        synced.current = true;
        setStrokes((mine) => [...board, ...mine.filter((s) => !board.some((b) => b.id === s.id))]);
        if (data.open === true) {
          sharedOpen.current = true;
          setOpen(true);
        }
      } catch {
        /* ignore */
      }
    });
    return () => room.unregisterTextStreamHandler(TOPIC.whiteboardSync);
  }, [room]);

  useEffect(() => {
    if (connection === ConnectionState.Connected && !synced.current && room.remoteParticipants.size > 0) {
      void send({ t: "req" });
    }
  }, [connection, room, send]);

  useEffect(() => {
    if (open) setUnseen(false);
  }, [open]);

  const isMod = isModParticipant(localParticipant);

  const toggle = useCallback(() => {
    const next = !openRef.current;
    setOpen(next);
    // A host's board opens and closes for everyone
    if (isMod) {
      sharedOpen.current = next;
      void send({ t: next ? "open" : "close" });
    }
  }, [isMod, send]);

  const addPoints = useCallback(
    (id: string, color: string, width: number, pts: number[]) => {
      setStrokes((s) => applySegment(s, localParticipant.identity, { id, c: color, w: width, p: pts }));
      void send({ t: "seg", id, c: color, w: width, p: pts });
    },
    [localParticipant, send],
  );

  const undo = useCallback(() => {
    const mine = [...strokesRef.current].reverse().find((s) => s.author === localParticipant.identity);
    if (!mine) return;
    setStrokes((s) => applyUndo(s, localParticipant.identity, mine.id));
    void send({ t: "undo", id: mine.id });
  }, [localParticipant, send]);

  const clear = useCallback(() => {
    if (!isMod) return;
    setStrokes([]);
    void send({ t: "clear" });
  }, [isMod, send]);

  return { strokes, open, toggle, unseen, addPoints, undo, clear, canClear: isMod, identity: localParticipant.identity };
}

function draw(ctx: CanvasRenderingContext2D, strokes: Stroke[], w: number, h: number) {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const s of strokes) {
    if (s.points.length < 2) continue;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = (s.width / 1000) * w;
    ctx.beginPath();
    ctx.moveTo(s.points[0] * w, s.points[1] * h);
    if (s.points.length === 2) ctx.lineTo(s.points[0] * w + 0.01, s.points[1] * h);
    for (let i = 2; i < s.points.length; i += 2) ctx.lineTo(s.points[i] * w, s.points[i + 1] * h);
    ctx.stroke();
  }
}

export function WhiteboardView({ board }: { board: ReturnType<typeof useWhiteboard> }) {
  const t = useTranslations("whiteboard");
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [color, setColor] = useState(BOARD_COLORS[0]);
  const [thick, setThick] = useState(false);
  const [eraser, setEraser] = useState(false);
  const current = useRef<{ id: string; buffer: number[]; timer: ReturnType<typeof setInterval> | null } | null>(null);
  const counter = useRef(0);

  // Keep a 16:9 board that fits the available space
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const { width, height } = el.getBoundingClientRect();
      const w = Math.min(width, (height * 16) / 9);
      setSize({ w: Math.floor(w), h: Math.floor((w * 9) / 16) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = canvas.current;
    if (!c || size.w === 0) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = size.w * dpr;
    c.height = size.h * dpr;
    const ctx = c.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw(ctx, board.strokes, size.w, size.h);
  }, [board.strokes, size]);

  const strokeColor = eraser ? ERASER : color;
  const strokeWidth = eraser ? 40 : thick ? 8 : 3;

  function point(e: React.PointerEvent): [number, number] {
    const r = canvas.current!.getBoundingClientRect();
    return [roundCoord((e.clientX - r.left) / r.width), roundCoord((e.clientY - r.top) / r.height)];
  }

  function flush() {
    const cur = current.current;
    if (!cur || cur.buffer.length === 0) return;
    board.addPoints(cur.id, strokeColor, strokeWidth, cur.buffer);
    cur.buffer = [];
  }

  function onDown(e: React.PointerEvent) {
    e.currentTarget.setPointerCapture(e.pointerId);
    const id = `${board.identity}:${Date.now().toString(36)}${(counter.current++).toString(36)}`;
    current.current = { id, buffer: point(e), timer: setInterval(flush, 60) };
    flush();
  }

  function onMove(e: React.PointerEvent) {
    const cur = current.current;
    if (!cur) return;
    const [x, y] = point(e);
    cur.buffer.push(x, y);
  }

  function onUp() {
    const cur = current.current;
    if (!cur) return;
    flush();
    if (cur.timer) clearInterval(cur.timer);
    current.current = null;
  }

  function download() {
    const a = document.createElement("a");
    a.href = canvas.current!.toDataURL("image/png");
    a.download = "whiteboard.png";
    a.click();
  }

  const toolBtn = (active: boolean) =>
    `flex items-center gap-1 rounded-lg px-2 py-1 text-xs ${active ? "bg-white/25" : "hover:bg-white/10"}`;

  return (
    <div className="flex h-full flex-col gap-2" data-testid="whiteboard">
      <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-800 p-1.5">
        {BOARD_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={t("color")}
            onClick={() => {
              setColor(c);
              setEraser(false);
            }}
            className={`h-6 w-6 rounded-full border-2 ${!eraser && color === c ? "border-white" : "border-transparent"}`}
            style={{ background: c }}
          />
        ))}
        <span className="mx-1 h-5 w-px bg-white/20" />
        <button type="button" className={toolBtn(!thick && !eraser)} onClick={() => (setThick(false), setEraser(false))}>
          {t("thin")}
        </button>
        <button type="button" className={toolBtn(thick && !eraser)} onClick={() => (setThick(true), setEraser(false))}>
          {t("thick")}
        </button>
        <button type="button" className={toolBtn(eraser)} onClick={() => setEraser(true)} data-testid="wb-eraser">
          <Eraser size={14} />
          {t("eraser")}
        </button>
        <span className="mx-1 h-5 w-px bg-white/20" />
        <button type="button" className={toolBtn(false)} onClick={board.undo} data-testid="wb-undo">
          <Undo2 size={14} />
          {t("undo")}
        </button>
        {board.canClear && (
          <button
            type="button"
            className={toolBtn(false)}
            onClick={() => confirm(t("clearConfirm")) && board.clear()}
            data-testid="wb-clear"
          >
            <Trash2 size={14} />
            {t("clear")}
          </button>
        )}
        <button type="button" className={toolBtn(false)} onClick={download}>
          <Download size={14} />
          {t("download")}
        </button>
        <button type="button" className={`${toolBtn(false)} ms-auto`} onClick={board.toggle} data-testid="wb-close">
          <X size={14} />
          {t("close")}
        </button>
      </div>
      <div ref={box} className="flex min-h-0 flex-1 items-center justify-center">
        <canvas
          ref={canvas}
          style={{ width: size.w, height: size.h, touchAction: "none", cursor: "crosshair" }}
          className="rounded-lg shadow-lg"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          data-testid="wb-canvas"
        />
      </div>
    </div>
  );
}
