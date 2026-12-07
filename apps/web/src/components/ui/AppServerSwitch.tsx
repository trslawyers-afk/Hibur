"use client";

import { useEffect, useState } from "react";

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
}

/**
 * Inside the Android/iOS app (Capacitor), offers a way back to the app's server picker.
 * In a normal browser this renders nothing. (The Windows app has this in its menu.)
 */
export function AppServerSwitch({ label }: { label: string }) {
  const [href, setHref] = useState<string | null>(null);
  useEffect(() => {
    const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
    if (!cap?.isNativePlatform?.()) return;
    const origin = cap.getPlatform?.() === "ios" ? "capacitor://localhost" : "https://localhost";
    setHref(`${origin}/index.html?change=1`);
  }, []);
  if (!href) return null;
  return (
    <a href={href} className="hover:text-brand" data-testid="app-change-server">
      {label}
    </a>
  );
}
