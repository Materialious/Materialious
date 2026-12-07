# Android Local Downloads Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Android downloads run in the on-device Node runtime, and ffmpeg is replaced by mediabunny everywhere.

**Architecture:** `shared/src/download/merge.ts` (mediabunny packet copy) replaces `ffmpeg.ts` behind the same `mergeStreams` contract. The compiled shared package is synced into `static/nodejsAndroid/shared/`, where a new `downloadServer.js` exposes job-based download endpoints on the local proxy. The WebView polls the job and hands the finished file path to `FileSharer.save`.

**Tech Stack:** TypeScript (shared), CommonJS Node 24.5 (nodejsAndroid), mediabunny, youtubei.js, googlevideo, Svelte 5 client, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-07-android-local-downloads-design.md`

## Global Constraints

- Android runtime is Node 24.5.0; jsdom stays 29.x there.
- Packets must be fed to the muxer interleaved by timestamp.
- MP4 output: `Mp4OutputFormat({ fastStart: 'fragmented' })`.
- Progress: 0–90 % download bytes, 90–100 % merge timestamp, 100 at end.
- Android endpoints require the `X-Materialious-Session` check, like `/po-token`.
- Android never sends file bytes through the WebView.
- No commits unless the user asks.

## Review Focus

- Client disconnect / abort mid-merge → temp dir deleted, no unhandled rejection (Task 1 test).
- Corrupt or empty track input → `mergeStreams` rejects, temp dir deleted (Task 1 test).
- Unknown or already-deleted `downloadId` → 404, not a crash (Task 3 test).
- Failed download job → `state: 'error'` with message, partial file removed (Task 3 test).
- Leftover files from a killed app run → removed on startup (Task 3 test).

---

### Task 1: Shared mediabunny merge

**Files:**
- Create: `shared/src/download/merge.ts`, `shared/test/fixtures/` (tiny H.264/AAC MP4 and VP9/Opus WebM tracks), `shared/test/merge.test.mjs`
- Delete: `shared/src/download/ffmpeg.ts`
- Modify: `shared/src/download/index.ts`, `shared/src/download/download.ts`, `shared/package.json` (peer `mediabunny`, drop `ffmpeg-static`, build cleans `dist`), root `package.json` and `electron/package.json` (add `mediabunny`, drop `ffmpeg-static` incl. `allowScripts`)

**Interfaces:**
- Produces: `mergeStreams(options: MergeStreamsOptions): Promise<MergedStream>` (unchanged types), `inferMergeContainer` (moved to `merge.ts`, unchanged).

- [ ] Tests in `merge.test.mjs`: mp4 merge has 1 avc + 1 aac track with source packet counts; webm and mkv merges of vp9+opus likewise; progress reaches 100 and is non-decreasing; aborting the signal mid-way rejects/ends and the temp dir is gone; an empty audio stream rejects and the temp dir is gone.
- [ ] Run `npm --prefix shared test` → new tests fail.
- [ ] Implement `merge.ts`: temp files as today, `Input`+`FilePathSource`, `EncodedPacketSink` iterators interleaved by timestamp, `StreamTarget` → `PassThrough` → web stream, `close()` aborts and removes temp dir.
- [ ] Run `npm --prefix shared test` → pass. Run the existing root `npm test` → pass.

### Task 2: Sync shared code into the Android project

**Files:**
- Rename: `scripts/syncAndroidPoToken.mjs` → `scripts/syncAndroidShared.mjs` (copies all `shared/dist/**/*.js` to `static/nodejsAndroid/shared/`, writes `{ "type": "module" }`)
- Modify: root `package.json` `build:shared`, `.gitignore` (`static/nodejsAndroid/shared/`), `static/nodejsAndroid/poTokenServer.js` (import `./shared/browserRuntime.js`), `test/android-po-token-server.test.mjs` (ready check path), `static/nodejsAndroid/package.json` (+ `youtubei.js`, `googlevideo`, `mediabunny`)

- [ ] Run `npm run build:shared` → `static/nodejsAndroid/shared/download/index.js` exists, `potoken/` no longer created.
- [ ] Run `node --test test/android-po-token-server.test.mjs` with Node 24.13 → 5 pass.

### Task 3: Android download endpoints

**Files:**
- Create: `static/nodejsAndroid/downloadServer.js`, `test/android-download-server.test.mjs`
- Modify: `static/nodejsAndroid/index.js` (route `/download*` after the session check, pass `app.datadir()` from `bridge`, fall back to `os.tmpdir()`)

**Interfaces:**
- Produces: `createDownloadHandler({ dataDir, loadDownloadFn? }) → (req, res) => Promise<void>` and `parseDownloadRequest(body)`.
- HTTP: `POST /download/formats {videoId}` → `{title, formats}`; `POST /download {videoId, selection}` → `{downloadId}`; `GET /download/<id>` → `{state, progress, filename, mimeType, path?, error?}`; `DELETE /download/<id>` → 204.
- `loadDownloadFn` default imports `./shared/download/index.js` and returns `{ getDownloadSession, createDownload, SabrStream }`; tests inject a fake.

- [ ] Tests: invalid body → 400; formats returns the fake formats without text tracks; job goes running → done, file content equals fake stream, path under `<dataDir>/downloads`; failing fake → `state: 'error'` and no file; unknown id → 404 for GET and DELETE; DELETE removes the file; startup removes stale files in `<dataDir>/downloads`.
- [ ] Run with Node 24.13 → fail; implement; run → pass. Smoke `index.js` routing returns 401 without session.

### Task 4: Client wiring

**Files:**
- Create: `src/lib/api/android/download.ts` (`getDownloadFormatsAndroid(videoId): Promise<AvailableFormats>`, `startAndroidDownload(videoId, selection, onProgress?): Promise<DownloadResult>`)
- Modify: `src/lib/api/index.ts` (Android first in `getDownloadFormats`, `startDownload`, `isDownloadSupported`), `src/lib/components/watch/Download.svelte` (toasts on Android)

- [ ] `startAndroidDownload`: POST job, poll every 1000 ms, on `done` `FileSharer.save({ path, filename, contentType: mimeType, android: { saveDirectory: 'downloads' } })`, always DELETE the job, toast `downloadedCompletedAndroid`; on `error` throw with the message.
- [ ] Run `npm run check` and `npx prettier --check` on changed files → clean.

### Task 5: Final verification

- [ ] `npm test`, `npm run check`, `npm run build` → pass.
- [ ] Manual (user, on device): merged MP4/WebM, audio-only, long video; file appears in Downloads and plays.
