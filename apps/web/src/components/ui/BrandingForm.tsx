"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ImagePlus, Trash2 } from "lucide-react";
import { checkBrandColor } from "@/lib/branding";

const SUGGESTED = ["#0f365f", "#0f766e", "#1d4ed8", "#7c3aed", "#be123c", "#b45309", "#15803d", "#0f172a"];

/** Shrinks the logo to at most 400x160 so it stays small */
async function toLogoDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 400 / bitmap.width, 160 / bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
}

export function BrandingForm(props: { initialColor: string; initialLogo: string | null; defaultColor: string }) {
  const t = useTranslations("branding");
  const [color, setColor] = useState(props.initialColor);
  const [logo, setLogo] = useState<string | null>(props.initialLogo);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const colorProblem = checkBrandColor(color);

  async function onFile(f: File | undefined) {
    setError(null);
    if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type) || f.size > 5_000_000) {
      setError(t("badLogo"));
      return;
    }
    try {
      setLogo(await toLogoDataUrl(f));
    } catch {
      setError(t("badLogo"));
    }
  }

  async function save() {
    setStatus("saving");
    setError(null);
    const res = await fetch("/api/account/branding", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ color: color === props.defaultColor ? null : color, logo }),
    });
    if (res.ok) setStatus("saved");
    else {
      setStatus("error");
      const data = await res.json().catch(() => ({}));
      setError(data.error === "too_light" ? t("tooLight") : data.error === "bad_logo" ? t("badLogo") : t("saveFailed"));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="card flex flex-col gap-3">
        <h2 className="font-bold">{t("logo")}</h2>
        <p className="text-sm text-slate-600">{t("logoHint")}</p>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex h-20 w-48 items-center justify-center rounded-lg border border-dashed bg-slate-50">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {logo ? <img src={logo} alt="" className="max-h-16 max-w-44 object-contain" data-testid="logo-preview" /> : <span className="text-xs text-slate-400">{t("noLogo")}</span>}
          </div>
          <button type="button" className="btn-secondary" onClick={() => file.current?.click()} data-testid="logo-upload">
            <ImagePlus size={18} />
            {t("chooseLogo")}
          </button>
          {logo && (
            <button type="button" className="btn-secondary" onClick={() => setLogo(null)}>
              <Trash2 size={18} />
              {t("removeLogo")}
            </button>
          )}
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} data-testid="logo-file" />
        </div>
      </section>

      <section className="card flex flex-col gap-3">
        <h2 className="font-bold">{t("color")}</h2>
        <div className="flex flex-wrap items-center gap-2">
          {SUGGESTED.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={c}
              onClick={() => setColor(c)}
              className={`h-9 w-9 rounded-full border-4 ${color === c ? "border-slate-900" : "border-white shadow"}`}
              style={{ background: c }}
            />
          ))}
          <label className="ms-2 flex items-center gap-2 text-sm">
            {t("custom")}
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-9 w-12 cursor-pointer" data-testid="brand-color" />
          </label>
        </div>
        {colorProblem === "too_light" && <p className="text-sm text-amber-700">{t("tooLight")}</p>}
      </section>

      <section className="card flex flex-col gap-3">
        <h2 className="font-bold">{t("preview")}</h2>
        <div className="overflow-hidden rounded-xl border" style={{ ["--brand" as string]: color, ["--color-brand" as string]: color }}>
          <div className="flex items-center gap-3 bg-slate-900 px-4 py-3 text-white">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {logo && <img src={logo} alt="" className="h-8 max-w-32 rounded bg-white object-contain p-0.5" />}
            <span className="font-semibold">{t("sampleMeeting")}</span>
          </div>
          <div className="flex justify-center bg-slate-50 p-4">
            <span className="btn-primary">{t("sampleButton")}</span>
          </div>
        </div>
      </section>

      <div className="flex items-center gap-3">
        <button type="button" className="btn-primary" onClick={save} disabled={status === "saving" || !!colorProblem} data-testid="branding-save">
          {t("save")}
        </button>
        {status === "saved" && <span className="text-sm text-green-700" data-testid="branding-saved">{t("saved")}</span>}
        {error && <span className="text-sm text-red-600">{error}</span>}
      </div>
    </div>
  );
}
