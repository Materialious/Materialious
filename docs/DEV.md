### Development Environment Setup

This guide runs Materialious with its own backend, the same setup as the `wardpearce/materialious-full` Docker image. The Vite development server serves both the web app and the API routes, so you don't need Docker, a reverse proxy or a separate database server.

#### Prerequisites

- [Git](https://git-scm.com/)
- [Node.js](https://nodejs.org/) 26, the version used in CI

#### Install Materialious

1. Clone the repository and enter the web app's directory:

   ```bash
   git clone https://github.com/Materialious/Materialious.git
   cd Materialious/materialious
   ```

2. Install dependencies (this also runs the `postinstall` script, which patches Shaka Player for local playback):

   ```bash
   npm install
   ```

3. Create a `.env` file in the same directory:

   ```bash
   # Turns the backend on.
   PUBLIC_BUILD_WITH_BACKEND="true"

   # Stored in the current directory and ignored by Git.
   DATABASE_CONNECTION_URI="sqlite:materialious-dev.db"

   # Signs session cookies. Must be at least 16 characters.
   COOKIE_SECRET="only-for-local-development"

   # Lets you register an account. "admin" gets admin privileges.
   PUBLIC_REGISTRATION_ALLOWED="true"
   PUBLIC_ADMIN_USERNAMES="admin"

   # Convenient locally. Don't use these on a public instance.
   PUBLIC_CAPTCHA_DISABLED="true"
   RATE_LIMIT_DISABLED="true"
   ```

4. Start the development server:

   ```bash
   npm run dev
   ```

5. Open `http://localhost:5173` and register an account with the username `admin`.

The database tables are created and migrated on the first request. To start again with an empty database, stop the server and delete `materialious-dev.db`.

#### Backend Configuration

Restart the development server after changing `.env`. These are the settings you're most likely to need:

| Variable | Description |
|----------|-------------|
| `PUBLIC_INTERNAL_AUTH` | Set to `"false"` to run without accounts. Also set `PUBLIC_REQUIRE_AUTH` to `"false"`; no database or cookie secret is needed. |
| `PUBLIC_REQUIRE_AUTH` | Set to `"false"` to use the app and its proxy without logging in |
| `PUBLIC_DEFAULT_INVIDIOUS_INSTANCE` | Invidious instance to use, for example `"http://localhost:3000"`. Requests go through the backend's proxy, so Invidious needs no CORS configuration. |
| `PUBLIC_DEFAULT_RETURNYTDISLIKES_INSTANCE` | Return YouTube Dislike instance |
| `PUBLIC_DEFAULT_SPONSERBLOCK_INSTANCE` | SponsorBlock instance |
| `PUBLIC_DEFAULT_DEARROW_INSTANCE` | DeArrow instance |
| `PUBLIC_DEFAULT_SETTINGS` | JSON string of default settings (see [SETTINGS](./SETTINGS.md)) |

See [DOCKER-FULL](./DOCKER-FULL.md#docker-compose) for the rest. All variables are declared in [`src/env.ts`](../materialious/src/env.ts); add new ones there.

#### Where the Backend Lives

| Path | Contents |
|------|----------|
| [`src/hooks.server.ts`](../materialious/src/hooks.server.ts) | Runs on every request: rate limits, database setup and session lookup |
| [`src/routes/api/`](../materialious/src/routes/api/) | API routes, including accounts, the proxy, downloads and PoTokens |
| [`src/lib/server/`](../materialious/src/lib/server/) | Server-only code, including the database models (`database.ts`) and migrations (`migrations.ts`) |
| [`shared/`](../materialious/shared/) | `@materialious/shared`, code used by the web server, Electron and Android. `npm run dev` builds it once at startup, so restart after changing it. |

#### Testing a Production Build

`npm run build` reads `PUBLIC_BUILD_WITH_BACKEND` from the shell, not from `.env`. Without it you get the static site instead of the server:

```bash
PUBLIC_BUILD_WITH_BACKEND=true npm run build
ORIGIN=http://localhost:3000 node --env-file=.env build
```

Then open `http://localhost:3000`.

#### Running Checks

Before submitting a pull request, run the tests and the checks that are executed in CI:

```bash
npm test            # Unit tests (not run in CI)
npm run check       # Svelte type-checking
npm run eslint      # Linting
npm run build       # Production build
```

The contributor list is a committed snapshot. When preparing a release, set
`LATEST_VERSION` in `update_versions.py` and run the script from the repository
root. The script refreshes `materialious/static/localApi/ghContributors.json`;
review and commit that snapshot with the version changes before tagging. The
script needs Python 3, the `requests` package, and access to the GitHub API.
Normal builds use the committed snapshot so they do not depend on GitHub's live
contributor count.

### App Type Overview

Materialious can be built and run in four different configurations, each serving a different platform:

| App Type | Adapter | Runtime | Platform |
|----------|---------|---------|----------|
| **Static web (SPA)** | `@sveltejs/adapter-static` | NGINX or any static host | Browser (all) |
| **Full web (with backend)** | `@sveltejs/adapter-node` | Node.js server | Browser (all) |
| **Desktop** | `@sveltejs/adapter-static` + Capacitor Electron | Electron | Linux, macOS, Windows |
| **Android** | `@sveltejs/adapter-static` + Capacitor Android | Android WebView | Android |

The adapter is selected at build time via the `PUBLIC_BUILD_WITH_BACKEND` environment variable in [`vite.config.ts`](../materialious/vite.config.ts):

```js
const useSsr = process.env.PUBLIC_BUILD_WITH_BACKEND === 'true';
const adapter = useSsr
    ? adapterNode({ out: 'build', precompress: true })
    : adapterStatic({ fallback: 'index.html' });
```

#### Static Web (default)

- No environment variable required.
- Builds a pure single-page application with `adapterStatic({ fallback: 'index.html' })`.
- Supports PWA via `@vite-pwa/sveltekit` (service worker, offline manifest, icons).
- Runtime configuration uses placeholder substitution via `replace_env_vars.sh` when served by NGINX (see the [Dockerfile](../materialious/Dockerfile)).
- Published as `wardpearce/materialious` on Docker Hub.

#### Full Web (with backend)

- Set `PUBLIC_BUILD_WITH_BACKEND=true` before building (export in shell or set in Dockerfile).
- Uses `adapterNode` — the SvelteKit server handles both API routes and SSR.
- Provides an account system, proxy, proof-of-work captcha, and database support (PostgreSQL, MySQL, SQLite).
- Runtime configuration is handled natively by SvelteKit's `$app/env/public` and `$app/env/private`.
- Published as `wardpearce/materialious-full` on Docker Hub.

#### Desktop (Electron via Capacitor)

- Built using `@capacitor-community/electron` — wraps the static SPA build in an Electron shell.
- The [`electron/`](../materialious/electron/) directory contains its own `package.json`, `capacitor.config.ts`, and [`electron-builder.config.json`](../materialious/electron/electron-builder.config.json).
- The `@capawesome/capacitor-nodejs` plugin is removed from the desktop build via [`patch_capacitor_plugin.py`](../materialious/electron/patch_capacitor_plugin.py) (it's used by Android).
- Supports deb, rpm, AppImage, snap (Linux), universal DMG (macOS), and NSIS installer (Windows).
- Published to GitHub Releases and Snap Store. See [BUILDING](./BUILDING.md) for details.

#### Android (Capacitor)

- Built using Capacitor Android — wraps the static SPA build in a native Android WebView.
- Capacitor configuration is in [`capacitor.config.ts`](../materialious/capacitor.config.ts):
  ```ts
  server: {
      hostname: 'www.youtube.com', // Mimics YouTube origin for API calls
      androidScheme: 'https'
  }
  ```
- Includes `@capawesome/capacitor-nodejs` for running a Node.js runtime directly on the device (useful for YouTube API operations that require a PO token).
- The Android-specific Node.js sources live in [`nodejsAndroid/`](../materialious/nodejsAndroid/). Once `npm ci` has been run in `nodejsAndroid/`, `npm run build` bundles them with esbuild into `static/nodejsAndroid/index.js` and copies it into the app; `npm run build:android-node` rebuilds just the bundle.
- PoTokens on Android are minted in that Node.js runtime (`POST /po-token` in [`handlers/poToken.js`](../materialious/nodejsAndroid/handlers/poToken.js)), not in the WebView: YouTube rejects tokens minted inside the app's WebView. It runs the same BotGuard code as the web server and Electron (`@materialious/shared`, compiled into the bundle from `shared/src`), with jsdom 29 on the embedded Node.js 24 runtime.
- Supports custom Capacitor plugins for Android TV, color theme, music controls, screen orientation, and more (see [`src/lib/android/`](../materialious/src/lib/android/)).

#### Runtime Platform Detection

At runtime, the app detects its environment via `Capacitor.getPlatform()`:

| API | Returns | Used For |
|-----|---------|----------|
| `Capacitor.getPlatform()` | `'android'`, `'electron'`, or `'web'` | Branching on native vs. browser behavior |
| `Capacitor.isNativePlatform()` | `true` for Android or Electron | Unrestricted platform checks |

Key platform-specific behaviors:

- **Android:** Uses `@capacitor/preferences` instead of `localStorage`, `@capacitor/browser` for OAuth login, media controls via `@capgo/capacitor-media-session`, screen orientation, network status, status bar color theme, and Android TV plugins.
- **Electron:** Shows custom back/forward navigation buttons visible only on desktop, different settings UI sections.
- **Web:** Standard browser APIs (`localStorage`, `fetch`, etc.), PWA service worker, web export/import controls.
- **Fetch proxy** (`src/lib/fetchProxy.ts`): Routes requests differently per platform — on Android, images are proxied through CORS; on web, they use the configured Invidious instance directly.
- **`isUnrestrictedPlatform()`** (`src/lib/misc.ts`): Returns `true` if running on a full backend (`isOwnBackend()`) or a native platform (`Capacitor.isNativePlatform()`).
