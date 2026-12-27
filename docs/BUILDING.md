## Building

### Pull Request Checks

Every pull request to `main` runs automated checks before merging:

| Workflow                                                  | Trigger      | Checks                                                                                   |
| --------------------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------- |
| [pull-web.yml](../.github/workflows/pull-web.yml)         | PR to `main` | `npm install`, `npm run check` (Svelte type-checking), `npm run eslint`, `npm run build` |
| [pull-desktop.yml](../.github/workflows/pull-desktop.yml) | PR to `main` | Builds the Electron app on Linux, Windows and macOS — no publish                         |
| [pull-android.yml](../.github/workflows/pull-android.yml) | PR to `main` | Builds the standard and TV Android APKs/AABs (unsigned, no upload)                       |

### Release Triggers

Releases are built when a pull request with the `release` label is merged into `main`. Pull requests that only change Markdown files, `fastlane/` or translations (`materialious/src/lib/i18n/`) are ignored. Each workflow below can also be started manually with `workflow_dispatch`.

| Workflow                                                    | Produces                                                              |
| ----------------------------------------------------------- | --------------------------------------------------------------------- |
| [prod-web.yml](../.github/workflows/prod-web.yml)           | `wardpearce/materialious` Docker image                                |
| [prod-full-web.yml](../.github/workflows/prod-full-web.yml) | `wardpearce/materialious-full` Docker image                           |
| [prod-release.yml](../.github/workflows/prod-release.yml)   | GitHub release with the desktop, Android and Android TV builds        |

`prod-release.yml` calls `prod-desktop.yml` and `prod-android.yml` in parallel. Once both succeed, it uploads their artifacts to a draft GitHub release tagged with the version from `materialious/package.json`, then publishes it. It fails if that tag already points to a different commit, so bump the version first.

All workflows that set up Node.js use Node.js 26.

### Web Deployment (via Docker)

Materialious supports web deployment through two Docker images:

#### `wardpearce/materialious` (legacy, static)

- Built by [prod-web.yml](../.github/workflows/prod-web.yml).
- Uses [Dockerfile](../materialious/Dockerfile) — a multi-stage build:
  1. **Builder stage:** `node:latest`, installs dependencies with `npm install --legacy-peer-deps`, runs `npm run build`, prunes dev dependencies.
  2. **Runtime stage:** `nginx:alpine`, serves the built static files.
- Placeholder environment variables are injected into `.env` and baked into the JS bundle. At container startup, [replace_env_vars.sh](../materialious/replace_env_vars.sh) performs runtime substitution of these placeholders in the built JS/HTML.
- Published to Docker Hub as `wardpearce/materialious:latest` and `wardpearce/materialious:<version>` for `linux/amd64` and `linux/arm64`.

#### `wardpearce/materialious-full` (with backend)

- Built by [prod-full-web.yml](../.github/workflows/prod-full-web.yml).
- Uses [FullDockerfile](../materialious/FullDockerfile) — also multi-stage:
  1. **Builder stage:** `node:26-alpine`, sets `PUBLIC_BUILD_WITH_BACKEND=true` (enables SvelteKit node adapter), installs dependencies with `npm install --legacy-peer-deps`, runs `npm run build`, prunes dev dependencies.
  2. **Runtime stage:** `node:26-alpine`, runs the SvelteKit node server directly (no NGINX).
- Includes an account system, proxy, PoW captcha, and database support. See [DOCKER-FULL](./DOCKER-FULL.md) for configuration.
- Published to Docker Hub as `wardpearce/materialious-full:latest` and `wardpearce/materialious-full:<version>` for `linux/amd64` and `linux/arm64`.

### Desktop Release (via GitHub Releases)

Built by [prod-desktop.yml](../.github/workflows/prod-desktop.yml), called by `prod-release.yml`.

**Build matrix:**

| Runtime     | OS             | Format                                |
| ----------- | -------------- | ------------------------------------- |
| `linux-x64` | ubuntu-latest  | deb, rpm, AppImage, snap, zip         |
| `win-x64`   | windows-latest | NSIS installer, zip, 7z               |
| `osx-x64`   | macOS-latest   | macOS universal binary (`.dmg`, zip)  |

**Build process:**

1. `npm ci` — install dependencies.
2. `ELECTRON_BUILD=true npm run build` — build the web app. `ELECTRON_BUILD=true` includes the desktop updater bridge in the web bundle; the web and Android builds leave it out and never show the Update settings tab.
3. `npx cap sync @capacitor-community/electron` — synchronize Capacitor with the Electron platform.
4. `npm prune --omit=dev` — remove development modules after Capacitor sync.
5. [patch_capacitor_plugin.py](../materialious/electron/patch_capacitor_plugin.py) — removes the `@capawesome/capacitor-nodejs` plugin from the Electron build (not needed on desktop).
6. `npm install` in `materialious/electron/` — install Electron-specific dependencies.
7. For Linux: install `snapcraft`, needed to build the snap.
8. `npm run electron:make-no-publish` — builds the packages via [electron-builder](https://www.electron.build/) using [electron-builder.config.json](../materialious/electron/electron-builder.config.json).

**Self updates:**

The packaged app checks GitHub for a new release on launch and asks whether to update; if accepted it downloads the update and restarts. The Update settings tab adds a manual check, an option to install updates automatically on quit, and "Check for updates automatically" (on by default), which runs the launch and background checks; turning it off is stored in `updates.json` in the app's user data folder. Self updates are only enabled for installs that Materialious manages itself:

- **Windows:** the NSIS installer (not the zip or 7z).
- **macOS:** signed builds.
- **Linux:** the AppImage, and the deb and rpm packages when `dpkg`/`rpm` reports the executable belongs to the `materialious` package. Snap, Flatpak, the zip, and packages repackaged by someone else (for example AUR packages that unpack the deb) are left to their package manager. Packagers can also remove `resources/app-update.yml` to turn self updates off.

**electron-builder targets:**

- **Linux:** deb, rpm, AppImage, snap, zip (x64 and arm64, snap is x64 only)
- **macOS:** universal binary (x64 + arm64)
- **Windows:** NSIS installer, 7z, zip (x64 and arm64)

The packages, including the snap, are saved as workflow artifacts, which `prod-release.yml` uploads to the GitHub release. The workflow does not publish to the Snap Store.

### Desktop Release (via Flathub)

After `prod-release.yml` succeeds, [prod-flathub.yml](../.github/workflows/prod-flathub.yml) automatically:

1. Checks out the [Flathub repository](https://github.com/flathub/us.materialio.Materialious).
2. Fetches the latest release data from the Materialious GitHub releases API.
3. Downloads the `linux-x64.zip` and `linux-arm64.zip` assets and computes their SHA-256 hashes.
4. Fetches and hashes the [materialious.metainfo.xml](../materialious/electron/materialious.metainfo.xml) file.
5. Updates the Flatpak manifest (`us.materialio.Materialious.yml`) with the new URLs and checksums via `yq`.
6. Opens a pull request on the Flathub repository with the updated manifest.

### Android Release

Built by [prod-android.yml](../.github/workflows/prod-android.yml), called by `prod-release.yml` alongside the desktop build. The workflow builds both standard Android and Android TV editions; see Android TV Release below.

**Build process:**

1. `npm ci` — install dependencies.
2. `npm ci` in `materialious/nodejsAndroid/` — install the on-device Node.js code's dependencies for [Capawesome Capacitor Node.js](https://github.com/capawesome-team/capacitor-plugins/tree/main/packages/nodejs) on Android. It mints PoTokens (with `jsdom` and `bgutils-js`) and downloads videos on the device; the embedded runtime is Node.js 24.
3. `npm run build` — build the web app. Because those dependencies are installed, it first bundles the on-device code with esbuild into `static/nodejsAndroid/index.js` (generated, git-ignored), compiling `@materialious/shared` from its TypeScript sources, so neither the sources nor `node_modules` ship in the app. Without them (web, desktop and Docker builds) that step is skipped.
4. `npx cap sync` — synchronize Capacitor with the Android platform.
5. `npm prune --omit=dev` — remove development modules after Capacitor sync.
6. `setup-java` — configure JDK 21 (Zulu). The Gradle cache is restored separately, from the one saved by `pull-android.yml` on `main`.
7. `bash gradlew assembleRelease` and `bash gradlew bundleRelease` — produce the APKs and AAB.
8. Sign and verify the artifacts using the configured keystore.
9. Save the signed artifacts, which `prod-release.yml` uploads to the GitHub release.

### Android TV Release

The same [Android release workflow](../.github/workflows/prod-android.yml) builds both the standard and TV editions. It only runs when called by `prod-release.yml`; it is not triggered directly by a push or manual dispatch.

The build matrix sets `ANDROID_TV_BUILD=false` for standard Android and `ANDROID_TV_BUILD=true` for TV. This value must remain consistent for `npm run build`, `npx cap sync`, and the Gradle build: it selects the TV updater in the web bundle, includes the Android APK updater plugin, and adds the `.tv` application ID suffix. The standard edition excludes the updater plugin. Gradle checks that the synced plugin manifest matches the selected edition.

Each edition produces a universal APK, APKs for `armeabi-v7a`, `arm64-v8a`, and `x86_64`, and an AAB. The workflow signs APKs with Android build-tools 36.0.0 and AABs with `jarsigner`, and verifies their signatures. `prod-release.yml` then uploads them with `gh release upload --clobber`. TV filenames include `-tv`, so the two editions have distinct release assets. A rerun replaces assets with matching names. The TV updater looks for `app-universal-release-tv-signed.apk` in the latest GitHub release.
