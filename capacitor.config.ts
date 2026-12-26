import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Capacitor packaging for the Bhaktivedanta VedaBase Tamil web app.
 *
 * The Tamil library is a React SPA + Express/SQLite API (see src/server). The Android
 * shell loads the app from the running Express server (which also serves the built
 * `dist/` bundle) so that navigation, the admin dashboard, CSRF-protected sessions,
 * content checksums, the service worker and the IndexedDB offline library behave
 * exactly as they do in the desktop/mobile browser.
 *
 * Default: this PC's current LAN address on the production preview port (8790).
 * To rebuild for another address / network:
 *   CAPACITOR_SERVER_URL=http://192.168.x.x:8790 npm run android:sync
 *   cd android && gradlew.bat assembleDebug
 * Or point at a hosted HTTPS deployment (no cleartext needed):
 *   CAPACITOR_SERVER_URL=https://your-domain.example npm run android:sync
 */
const DEFAULT_SERVER_URL = 'http://192.168.29.194:8790';
const rawServerUrl = (process.env.CAPACITOR_SERVER_URL ?? DEFAULT_SERVER_URL).trim();
const useBundledAssets = rawServerUrl === '' || rawServerUrl.toLowerCase() === 'bundled';

let server: NonNullable<CapacitorConfig['server']> | undefined;
if (!useBundledAssets) {
  const parsed = new URL(rawServerUrl);
  server = {
    url: rawServerUrl,
    cleartext: parsed.protocol === 'http:',
    // Keep same-host navigation inside the app (the SPA uses path routes, not hash routes).
    allowNavigation: [parsed.hostname],
  };
}

const config: CapacitorConfig = {
  appId: 'com.vedabase.tamil',
  appName: 'Bhaktivedanta VedaBase Tamil',
  webDir: 'dist',
  ...(server ? { server } : {}),
  android: {
    // The reading view uses warm cream backgrounds; match it to avoid a white flash.
    backgroundColor: '#F4D6A6',
  },
};

export default config;
