"use client";

import { createContext, useContext } from "react";

/** The meeting owner's logo and color (Pro), or nothing */
export interface MeetingBranding {
  color: string | null;
  logo: string | null;
}

export const BrandingContext = createContext<MeetingBranding>({ color: null, logo: null });
export const useBranding = () => useContext(BrandingContext);

/** CSS variables that recolor everything inside (buttons, highlights, video tiles) */
export function brandStyle(b: MeetingBranding): React.CSSProperties | undefined {
  if (!b.color) return undefined;
  return { ["--brand" as string]: b.color, ["--color-brand" as string]: b.color };
}

export function BrandLogo({ className }: { className?: string }) {
  const { logo } = useBranding();
  if (!logo) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={logo} alt="" className={className} data-testid="brand-logo" />;
}
