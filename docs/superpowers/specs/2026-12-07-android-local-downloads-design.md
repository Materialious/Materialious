# Android on-device downloads, and replacing ffmpeg with mediabunny

## Intent

On Android, video downloads should run entirely on the phone, in the app's
embedded Node.js runtime (`static/nodejsAndroid`), instead of going through a
Materialious backend server. To make that possible, the video+audio merge step
can no longer depend on an `ffmpeg` binary, which does not exist on Android.
Instead of keeping two merge implementations, ffmpeg is replaced everywhere
(web server, Electron, Android) by [mediabunny](https://mediabunny.dev), a
pure-TypeScript muxer.

## Evidence for the mediabunny switch

A throwaway spike (2026-12-07) downloaded 7 real videos through the existing
`SabrStream` and merged each with both the current ffmpeg command and a
mediabunny packet-copy merge:

- H.264+AAC→MP4 (240p, 1080p60, 72 min 720p), VP9+Opus→WebM (1080p60,
  60 min 720p), VP9+Opus→MKV, AV1+AAC→MKV.
- Every mediabunny output had every video and audio packet byte-identical to
  the source tracks, zero decode errors, and source timestamps preserved exactly
  (ffmpeg's `-fflags +genpts` shifts audio by up to 33 ms).
- Merge time: at most ~2 s for an hour-long video (downloads take minutes).
- Memory: with the V8 heap capped at 32 MB the merge peaked at ~170 MB RSS
  and produced identical output.
- Requirement found: packets must be fed to the muxer in timestamp order across
  both tracks; copying the tracks concurrently makes the muxer buffer.
- AV1 in MKV: mediabunny keeps the 2-byte temporal-delimiter OBU per packet
  that ffmpeg strips. Both decode cleanly. The download dialog never requests
  AV1 today.

## Goals

- Android: list formats, download, merge and save to the phone's public
  Downloads folder without any Materialious backend.
- Android: the download button is available whenever downloads are not
  disabled by `PUBLIC_DOWNLOAD_DISABLED`, regardless of which backend is in use.
- Web server and Electron: same behaviour as today, with mediabunny instead of
  ffmpeg.
- Remove `ffmpeg-static` and every ffmpeg code path.

## Non-goals

- A cancel button for downloads (none exists today).
- Downloading several videos at once from the UI (the dialog already allows one
  at a time).
- Bundling the Android Node project with esbuild to shrink it.
- iOS.

## Anti-goals

- On Android, a download that goes through the Materialious backend.
- Passing the video through the WebView as base64 (today's Android path holds
  the whole file in WebView memory several times over).
- Any regression in web or Electron downloads.

## Approaches considered

For the merge step on Android:

1. **mediabunny everywhere (picked).** One pure-JS merge for all platforms,
   no native binaries, removes 77 MB of `ffmpeg-static`. Verified by the
   spike above.
2. **Bundle an Android ffmpeg build.** Identical output to desktop, but adds
   20–40 MB to the APK and needs a self-maintained build (ffmpeg-kit is retired).
3. **No merging on Android.** Smallest change, but the default "merged"
   download would not work.

Picked by the user after seeing the spike results.

## Design

### 1. Shared merge (`shared/src/download/`)

- Replace `ffmpeg.ts` with a mediabunny-based `merge.ts`, keeping the
  `mergeStreams(options) → { stream, close }` contract so `createDownload`,
  `/api/download` and Electron do not change.
- Keep the existing shape: write the video and audio `ReadableStream`s to two
  temp files (progress 0–90 % by bytes, as today), then merge from
  `FilePathSource`s.
- Merge by copying encoded packets with `EncodedPacketSink`, interleaved by
  timestamp, into `EncodedVideoPacketSource`/`EncodedAudioPacketSource`,
  passing each track's decoder config with its first packet.
- Output via mediabunny `StreamTarget` into the returned `ReadableStream`.
  MP4 uses `fastStart: 'fragmented'` (same streamable layout as today's
  `frag_keyframe+empty_moov`), WebM and MKV use their output formats.
- Merge progress 90–100 % from the last written packet timestamp against the
  media duration.
- `close()` keeps today's semantics: abort, stop the merge, delete the temp dir.
- `inferMergeContainer` stays as is.
- Remove `resolveFFmpegPath`, the ffmpeg export, `ffmpeg-static` from the root,
  `electron` and `shared` package.json files (and Electron's
  `allowBuilds`-style entries), and any `FFMPEG_PATH` mention in docs.
- Add `mediabunny` as a shared peer dependency and a root/Electron dependency.

### 2. Android Node runtime (`static/nodejsAndroid/`)

- `scripts/syncAndroidPoToken.mjs` becomes a general sync of the compiled
  shared code the Android project needs (PoToken runtime plus the download
  modules and what they import). Rename it accordingly.
- Add `youtubei.js`, `googlevideo` and `mediabunny` to the Android
  `package.json`, at the versions the shared package expects.
- New `downloadServer.js`, wired into `index.js` behind the same
  `X-Materialious-Session` check as `/po-token`:
  - `POST /download/formats` `{ videoId }` → `{ title, formats }` (same
    response as the web `/api/download/formats`).
  - `POST /download` `{ videoId, selection }` → `{ downloadId }`
    immediately; the download runs in the background and writes the result to
    `<app.datadir()>/downloads/<downloadId>.<ext>`.
  - `GET /download/<downloadId>` → `{ state: 'running' | 'done' | 'error',
    progress, filename, mimeType, path?, error? }`.
  - `DELETE /download/<downloadId>` → deletes the file and forgets the job.
- Inputs validated the same way as the web route (11-char video ID, selection
  fields and types).
- On startup, delete anything left in the downloads temp folder from a previous
  run.
- The download session (`getDownloadSession`) mints its PoToken in this same
  runtime, as on the server.

### 3. Android client (`src/lib/`)

- New `startAndroidDownload` and `getDownloadFormatsAndroid` beside the
  Electron ones, using `originalFetch` to `corsProxyUrl` with the native
  session token (same pattern as `androidPoTokenMinter`).
- Progress: poll `GET /download/<id>` once a second (same cadence as the web
  path) and forward `progress` to the dialog.
- When done: `FileSharer.save({ path, filename, contentType: mimeType,
  android: { saveDirectory: 'downloads' } })`, then `DELETE` the job
  whether saving worked or not. Show the existing
  `downloadedCompletedAndroid` toast.
- `getDownloadFormats`, `startDownload` and `isDownloadSupported` in
  `src/lib/api/index.ts` check Android first, before the backend and companion
  branches.
- `Download.svelte` shows its completion and error toasts on Android as well.

## Testing

- Shared: a test merging small committed fixture files (a few seconds each of
  H.264, AAC, VP9 and Opus) and asserting both tracks, their codecs, packet
  counts and durations in the output, plus the `close()` cleanup and abort
  paths.
- Android: endpoint tests in the style of `test/android-po-token-server.test.mjs`
  (validation, 401 without session, job lifecycle, temp file deletion), with
  the SABR download replaced by a fake.
- Manual on a device: merged MP4 and WebM downloads, audio-only, a long video,
  and that the file shows up in Downloads and plays.

## Left to the builder

- Fixture generation and size (keep it small; they are committed).
- Exact module layout inside `nodejsAndroid` and the renamed sync script.
- Whether progress for audio-only and video-only (unmerged) downloads uses
  bytes, as `createDownload` already does.
