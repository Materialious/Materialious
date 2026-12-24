# Local Account Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Materialious is fully usable without a login, and one QR scan merges local data between two devices.

**Architecture:** One provider rule picks Invidious, Materialious or local storage per kind of data. Local data lives in the existing Dexie database. Transfer uses Trystero (WebRTC, Nostr discovery), with pure modules for codes, validation and merging.

**Tech Stack:** Svelte 5, Dexie, zod, `@svelte-put/qr` (already installed), `trystero@0.27.0`, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-24-local-account-design.md`

## Global Constraints

- Paths below are relative to `materialious/`.
- History cap 1,000. Payload limit 10 MB. Code: 16 characters, valid five minutes, one transfer.
- No camera permission. No TURN server. Cloudflare STUN only. No stored Trystero identity.
- Only the device label and counts are sent before both sides press Merge.
- Modules tested with `node --test` must not import `#lib/*` at runtime.
- The user is editing this working tree: change only the lines needed, and do not commit.

## Found while planning

`fetchChannelRSS` stores its bookkeeping in `channelSubscriptions` even for channels that belong
to a Materialious account, so they look like local subscriptions after logout. Version 6 adds a
`channelFetchState` table for bookkeeping, copied from the existing rows on upgrade.

## Review Focus

- Logging out of Materialious must not add its channels to local subscriptions (Task 2).
- A failing Invidious instance must not stop YouTube refreshes, or the reverse (Task 2).
- Opening someone's link must not send data without pressing Merge (Task 6).
- The other device closing mid-transfer shows an error, not an endless spinner (Task 6).
- A malformed or oversized payload changes nothing (Tasks 4 and 5).

---

### Task 1: Provider rule

**Files:** Create `src/lib/accountProviders.ts`, `test/account-providers.test.ts`. Modify `src/lib/backend.ts`.

**Produces:** `resolveSubscriptionProvider({ youtubeEngine, materialious, invidious }: Record<string, boolean>): 'invidious' | 'materialious' | 'local'`; `getSubscriptionProvider()` in `backend.ts`.

- [ ] Test every row of the spec's provider table, run it and see it fail, implement, see it pass.

### Task 2: Local subscriptions and feed on both engines

**Files:** Modify `src/lib/dexie.ts` (version 6: `playlists: 'playlistId'`, `channelFetchState: 'channelId'`), `src/lib/api/youtubejs/subscriptions.ts`, `src/lib/api/backend/subscriptions.ts`, `src/lib/api/index.ts`, `src/lib/auth.ts`.

- [ ] Per-channel fetch: YouTube RSS on the YouTube engine, `getChannelContentInvidious(id, { type: 'videos' })` otherwise.
- [ ] Global retry time is stored per source (`youtube` or the instance URL).
- [ ] Bookkeeping goes to `channelFetchState`; a subscription row is only ever updated, never created, by a fetch.
- [ ] Clear the feed when its owner changes between local and Materialious.
- [ ] `getSubscriptions`, `amSubscribed`, `postSubscribe`, `deleteUnsubscribe` and `getFeed` switch on `getSubscriptionProvider()`. A missing channel name is looked up with `getChannel`.

### Task 3: Local playlists and interface

**Files:** Create `src/lib/api/local/playlist.ts`. Modify `src/lib/api/index.ts`, `navPages.ts`, `Author.svelte`, `PlaylistManager.svelte`, `PlaylistImport.svelte`, `ExportImport.svelte`, the `playlists`, `playlist/[slug]` and `subscriptions` routes, `src/routes/+layout.ts`, `en.json`.

**Produces:** `isLocalPlaylist(id)`, `getPersonalPlaylistsLocal()`, `getPlaylistLocal(id, page)`, `postPersonalPlaylistLocal(title): Promise<string>`, `deletePersonalPlaylistLocal(id)`, `addPlaylistVideoLocal(id, video)`, `removePlaylistVideoLocal(id, indexId)`.

- [ ] Implement, remove the login gates, label local playlists "This device", hide their share action.
- [ ] `npm test` and `npm run check` report no errors.

### Task 4: Codes, validation and merging

**Files:** Create `src/lib/deviceTransfer/code.ts`, `payload.ts`, `merge.ts`, `test/device-transfer.test.ts`.

**Produces:**
- `generateTransferCode()`, `formatTransferCode(code)`, `parseTransferInput(text): string | null`, `transferLink(target: 'app' | 'browser', code, browserBase)`, `deriveTransferRoom(code): Promise<{ roomId, password }>`
- `parseTransferPayload(json: string): { data: TransferData } | { error: 'version' | 'invalid' }`
- `mergeHistory`, `mergeSubscriptions`, `mergeFavourites`, `mergePlaylists`, each `(local, remote) => merged`

- [ ] Tests: bare, spaced, app-link and browser-link input; rejects wrong lengths; room ID does not contain the code; wrong version, bad date, `javascript:` image and oversized input rejected; every merge rule, the 1,000 cap, and that merging twice changes nothing.

### Task 5: Reading and writing Dexie

**Files:** Create `src/lib/deviceTransfer/data.ts`.

**Produces:** `readTransferData(): Promise<TransferData>`, `applyTransferData(remote): Promise<void>` (one transaction over all four tables).

### Task 6: Connection and interface

**Files:** Create `src/lib/deviceTransfer/session.ts`, `scannedCode.ts`, `src/lib/components/settings/DeviceTransfer.svelte`. Modify `Settings.svelte`, `tabs.ts`, `src/routes/(app)/settings/+page.svelte`, `src/routes/+layout.svelte`, `src/routes/+layout.ts`, `en.json`, `README.md`.

**Produces:** `startTransfer(code, onUpdate): TransferSession` with `confirm()` and `cancel()`.

Messages: `summary` {version, label, counts, historyEnabled}, `data` (payload, sent once both sides accept), `accept`, `done`, `cancel`.

- [ ] Browser test with two isolated profiles: merge both ways, decline, close mid-way, repeat.

### Task 7: Final checks

- [ ] `npm test`, `npm run check`, lint on changed files, production build, and Trystero not in the initial bundle.
