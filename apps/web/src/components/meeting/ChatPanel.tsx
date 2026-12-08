"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Download, Paperclip, X } from "lucide-react";
import type { Participant } from "livekit-client";
import { formatBytes, type ChatMessage } from "./chat";

export function ChatPanel(props: {
  messages: ChatMessage[];
  participants: Participant[];
  localIdentity: string;
  onSend: (text: string, toIdentity: string | null) => Promise<void>;
  onSendFile: (file: File, toIdentity: string | null) => Promise<void>;
  /** Upload progress 0–100 while a file is being sent */
  sendingFile: number | null;
  onClose: () => void;
}) {
  const t = useTranslations("chat");
  const [text, setText] = useState("");
  const [to, setTo] = useState<string>("");
  const listRef = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const others = props.participants.filter((p) => p.identity !== props.localIdentity);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [props.messages.length]);

  // If the private recipient left, fall back to everyone
  useEffect(() => {
    if (to && !others.some((p) => p.identity === to)) setTo("");
  }, [others, to]);

  return (
    <aside className="flex h-full w-full flex-col bg-white text-slate-900 sm:w-80" data-testid="chat-panel">
      <div className="flex items-center justify-between border-b p-3">
        <h2 className="font-semibold">{t("title")}</h2>
        <button onClick={props.onClose} aria-label={t("close")} className="rounded p-1 hover:bg-slate-100">
          <X size={18} />
        </button>
      </div>
      <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto p-3" data-testid="chat-messages">
        {props.messages.length === 0 && <p className="text-center text-sm text-slate-400">{t("empty")}</p>}
        {props.messages.map((m) => (
          <div key={m.id} className={`flex flex-col ${m.outgoing ? "items-end" : "items-start"}`}>
            <div className="text-xs text-slate-500">
              {m.outgoing ? "" : m.fromName}
              {m.privatePeer && (
                <span className="ms-1 font-semibold text-purple-700">
                  {m.outgoing ? t("privateTo", { name: m.privatePeer.name }) : t("privateFrom", { name: m.privatePeer.name })}
                </span>
              )}
            </div>
            <div
              dir="auto"
              className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm ${
                m.privatePeer ? "bg-purple-100" : m.outgoing ? "bg-brand text-white" : "bg-slate-100"
              }`}
              data-testid="chat-message"
            >
              {m.file ? (
                <div className="space-y-1" data-testid="chat-file">
                  {m.file.image && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={m.file.url} alt="" className="max-h-48 rounded-lg bg-white object-contain" />
                  )}
                  <a
                    href={m.file.url}
                    download={m.file.name}
                    className="flex items-center gap-2 underline"
                    data-testid="chat-file-link"
                  >
                    <Download size={14} className="shrink-0" />
                    <span className="truncate">{m.file.name}</span>
                    <span className="shrink-0 text-xs opacity-75">{formatBytes(m.file.size)}</span>
                  </a>
                </div>
              ) : (
                m.text
              )}
            </div>
          </div>
        ))}
      </div>
      <form
        className="space-y-2 border-t p-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!text.trim()) return;
          const value = text;
          setText("");
          await props.onSend(value, to || null);
        }}
      >
        <label className="flex items-center gap-2 text-sm">
          {t("to")}
          <select className="input py-1" value={to} onChange={(e) => setTo(e.target.value)} data-testid="chat-recipient">
            <option value="">{t("everyone")}</option>
            {others.map((p) => (
              <option key={p.identity} value={p.identity}>
                {p.name || p.identity}
              </option>
            ))}
          </select>
        </label>
        {props.sendingFile !== null && (
          <p className="text-xs text-slate-500" data-testid="file-sending">
            {t("sendingFile", { progress: props.sendingFile })}
          </p>
        )}
        <div className="flex gap-2">
          <button
            type="button"
            className="shrink-0 rounded-lg border px-2 hover:bg-slate-100 disabled:opacity-50"
            onClick={() => fileInput.current?.click()}
            disabled={props.sendingFile !== null}
            aria-label={t("attach")}
            title={t("attach")}
            data-testid="chat-attach"
          >
            <Paperclip size={18} />
          </button>
          <input
            ref={fileInput}
            type="file"
            className="hidden"
            data-testid="chat-file-input"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void props.onSendFile(f, to || null);
            }}
          />
          <input
            className="input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t("placeholder")}
            maxLength={2000}
            dir="auto"
            data-testid="chat-input"
          />
          <button className="btn-primary" type="submit" data-testid="chat-send">
            {t("send")}
          </button>
        </div>
      </form>
    </aside>
  );
}
