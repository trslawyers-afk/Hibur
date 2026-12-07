import type { CapacitorConfig } from "@capacitor/cli";

/**
 * The mobile app is a native shell around the Hibur web app.
 *
 * - Default (testing): the app opens the shared launcher page (apps/launcher), where you type
 *   the server address once, e.g. https://192.168.1.20:8443 at home or a tunnel address.
 * - Production: build with HIBUR_SERVER_URL=https://meet.example.com and the app always opens
 *   that server (no launcher). Set it when running `npx cap sync`.
 */
const fixed = process.env.HIBUR_SERVER_URL?.replace(/\/$/, "");

const config: CapacitorConfig = {
  appId: "app.hibur.meet",
  appName: "Hibur",
  webDir: "../launcher",
  backgroundColor: "#f8fafc",
  server: fixed
    ? { url: fixed, cleartext: false }
    : {
        // Testing builds may open any server the user types in the launcher.
        // (Production builds set HIBUR_SERVER_URL instead and never use this.)
        allowNavigation: ["*"],
        // If the server cannot be reached, show the launcher again (instead of a dead error page)
        errorPath: "index.html",
      },
  android: {
    // Lets debug builds trust a locally installed development certificate
    // (see android/app/src/debug/res/xml/network_security_config.xml)
    webContentsDebuggingEnabled: !fixed,
  },
  ios: {
    contentInset: "always",
    limitsNavigationsToAppBoundDomains: false,
  },
};

export default config;
