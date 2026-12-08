import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { product } from "@hibur/config";
import { routing, isRtl } from "@/i18n/routing";
import { PwaSetup } from "@/components/ui/Pwa";
import "../globals.css";

export const metadata: Metadata = {
  title: product.name,
  description: product.name,
  applicationName: product.nameHe,
  icons: {
    icon: [{ url: "/favicon.ico", sizes: "48x48" }, { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: "/icons/apple-touch-icon.png",
  },
  // Installed on iPhone/iPad from "Add to Home Screen": opens full screen like an app
  appleWebApp: { capable: true, title: product.nameHe, statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: product.brandColor,
  width: "device-width",
  initialScale: 1,
  // Draw edge to edge in the installed app; padding keeps content clear of the notch
  viewportFit: "cover",
};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({ children, params }: LayoutProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  return (
    <html lang={locale} dir={isRtl(locale) ? "rtl" : "ltr"} style={{ ["--brand" as string]: product.brandColor }}>
      <body>
        <PwaSetup />
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
      </body>
    </html>
  );
}
