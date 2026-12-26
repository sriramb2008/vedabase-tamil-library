# Bhaktivedanta VedaBase Tamil

A private-first Tamil scripture library, reader and offline PWA built from the EPUB
collection in this project: பகவத் கீதை, ஸ்ரீமத் பாகவதம் (18 parts) and 19 smaller books
(38 EPUBs, 56.9 MB). React 19 + TypeScript + Vite SPA, Express 5 + `node:sqlite` API,
IndexedDB offline library, and a Capacitor Android shell.

## Quick start (browser preview)

Requirements: Node.js ≥ 22.5 (tested with Node 26.15.1) and npm.

```powershell
npm install                 # once
npm run admin:setup         # once: creates the single owner account from .env (never prints the password)
npm run scan                # optional: validate EPUBs + write staging/inventory.json
npm run import              # optional: import staged EPUBs as DRAFT books (never publishes)
npm run dev                 # starts API on 127.0.0.1:8787 + Vite on 127.0.0.1:5173
```

Open **http://127.0.0.1:5173/** (or http://localhost:5173/). API requests are proxied to
port 8787 by Vite. Books stay hidden until an administrator opens `/admin`, signs in with
`ADMIN_USERNAME` / `ADMIN_PASSWORD` from `.env`, previews the parsed TOC/units and clicks
**Publish**. After `npm run build`, `npm start` serves both the built SPA and the API from
`dist/` on `HOST`/`PORT` (defaults `127.0.0.1:8787`).

Digital preview check: `curl http://127.0.0.1:5173/api/health` → `{"status":"ok",...}`.

## Android (Capacitor)

The `android/` project packages the same web app as an installable Android app named
**Bhaktivedanta VedaBase Tamil** with the project logo as launcher icon (see
`docs/ANDROID.md` for the full toolchain setup, signing, networking notes and
limitations).

```powershell
# build web app + copy it & config into the Android project
npm run android:sync

# build the debug APK (JDK 21 + Android SDK 37 required; see docs/ANDROID.md)
cd android
.\gradlew.bat assembleDebug
# -> android\app\build\outputs\apk\debug\app-debug.apk
```

The Android WebView loads the app from the running Express server (default
`http://192.168.29.194:8790`), so navigation, admin, CSRF sessions, service-worker
offline cache and the IndexedDB library behave exactly as in the browser. Rebuild with a
different backend address using `CAPACITOR_SERVER_URL`:

```powershell
$env:CAPACITOR_SERVER_URL = "http://<pc-lan-ip>:8790"; npm run android:sync
```

## Project layout

| Path | Purpose |
| --- | --- |
| `src/client/` | React SPA: pages, components, reader, admin UI, IndexedDB offline library, sync, PWA registration |
| `src/server/` | Express API, EPUB parser + navigation derivation, SQLite library service, auth/sessions/CSRF, storage adapters |
| `src/shared/` | Types, constants, reading timer, stats/streaks, reminder logic shared by client & server |
| `scripts/` | `dev`, `scan`, `import`, `admin:setup`, `icons`, `make-icons` |
| `tests/` | Vitest suites + synthetic EPUB helper (`tests/helpers/epub.ts`) |
| `public/` | Logo, icons, theme boot script, notification service-worker script |
| `android/`, `capacitor.config.ts`, `assets/` | Capacitor Android project, config & launcher icon source |
| `staging/` | Generated inventory + staged copies of source EPUBs (gitignored) |
| `data/`, `storage/` | Local SQLite DB and master copies (gitignored, private) |

## Useful scripts

| Command | Description |
| --- | --- |
| `npm run dev` | API (8787) + Vite dev server (5173) together |
| `npm run build` | Typecheck + production build into `dist/` (also generates the PWA service worker) |
| `npm start` | Run the Express server serving `dist/` + API |
| `npm run admin:setup` | Create/update the single admin from `.env` |
| `npm run scan` / `npm run import` | Validate source EPUBs / import them as drafts |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest suite |
| `npm run android:sync` | Build web app + `cap sync android` |

## Security & privacy

- Local-first: book masters live in `storage/` (or an optional private GitHub repo via server-side
  token); reading progress and stats stay in the device's IndexedDB.
- `.env`, `data/`, `storage/`, `staging/`, EPUBs, APKs and local Android/Gradle state are gitignored.
- Admin is a single owner account with scrypt-hashed password, HttpOnly SameSite=Strict session
  cookie, CSRF header on state changes, login rate limiting/lockout, and audit log.
- Imported EPUB HTML is sanitised server-side; the client never executes source scripts.

## Notes

- **Android backend dependency:** the debug APK is a Capacitor WebView shell that loads the live
  app from the Express server, so the PC server must be reachable from the phone (same Wi-Fi and
  firewall allow rule, or USB `adb reverse`). It is not an offline-standalone APK.
- **Theme:** warm cream/gold VedaBase-style palette is the default; optional dark mode is applied
  only when explicitly chosen in Settings.
- **Google Play:** a debug APK is installable via sideloading; publishing to Play would require a
  release keystore, HTTPS-hosted backend and store compliance review (not done).
