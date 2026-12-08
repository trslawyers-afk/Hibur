import type { MetadataRoute } from "next";
import { product } from "@hibur/config";

/** Makes the site installable as an app (PWA) on computers and phones */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: product.nameHe,
    short_name: product.nameHe,
    description: "פגישות וידאו פשוטות, מאובטחות ובעברית",
    lang: "he",
    dir: "rtl",
    start_url: "/dashboard?source=pwa",
    scope: "/",
    display: "standalone",
    display_override: ["window-controls-overlay", "standalone"],
    background_color: "#0f172a",
    theme_color: product.brandColor,
    categories: ["business", "productivity", "social"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "פגישה חדשה", url: "/dashboard?source=pwa", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
