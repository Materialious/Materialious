# Content Filter Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Store content filters encrypted in the Materialious account, one row per filter, with an on/off switch on each device.

**Architecture:** The client gives each filter an ID (a keyed hash of its content) and remembers the IDs it last synced. Comparing local, remembered and account IDs shows what to add and remove. The server stores ciphertext rows and applies additions and removals in one transaction.

**Tech Stack:** SvelteKit 3, Svelte 5, Sequelize 6, zod 4, libsodium-wrappers-sumo, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-25-content-filter-sync-design.md`

## Global Constraints

- Paths are relative to `materialious/`, and commands run there, unless they start with `docs/`.
- Work on a branch, not `main`.
- Do not use the key-value storage. The server never receives a readable filter.
- Limits: 400,000 characters per `filterCipher`; 500 entries each in `add` and `remove`; 5,000 filters and 5,000,000 ciphertext characters per account.
- Request bodies must stay under 512K.
- Edits upload one second after the last change.
- Add translation keys to `en.json` only. Weblate handles the other languages.
- Modules tested with `node --test` cannot import `#lib/...`, `$app/...` or Svelte. Their relative runtime imports need a `.ts` extension.
- No new dependencies.

## Review Focus

1. The user edits a filter while the account's list is still loading: the edit survives (Task 5, step 4).
2. The user logs out and into another account in the same tab: the second account syncs and receives none of the first one's filters (Tasks 3 and 5).
3. A row cannot be read by this device: it stays in the account, and a local copy with the same ID is kept (Task 3).
4. The connection drops partway through a large upload: the next sync finishes it without duplicates or restored filters (Tasks 3 and 5).
5. The app talks to an older server without the route: filters keep working on the device, with no error message (Task 5).

## Files

| File | Responsibility |
|---|---|
| `src/lib/filtering/filterSchema.ts` (new) | Filter zod schemas, moved from `index.ts` |
| `src/lib/filtering/syncSchema.ts` (new) | Request and row zod schemas and limits, shared by client and server |
| `src/lib/filtering/syncPlan.ts` (new) | Pure sync logic: stable JSON, merge, batching |
| `src/lib/server/contentFilters.ts` (new) | Table definition and queries. Imports only Sequelize and `syncSchema.ts` |
| `src/routes/api/user/filters/+server.ts` (new) | `GET` and `POST` |
| `src/lib/api/backend/contentFilters.ts` (new) | Encrypt, decrypt and call the route |
| `src/lib/filtering/sync.ts` (new) | When to sync, stored sync state, messages |

---

### Task 1: Schemas

**Files:**
- Create: `src/lib/filtering/filterSchema.ts`, `src/lib/filtering/syncSchema.ts`
- Modify: `src/lib/filtering/index.ts`
- Test: `test/content-filter-schema.test.ts`

**Interfaces:**
- `filterSchema.ts` produces `zFilterOperatorEnum`, `zFilterGroup`, `zFilterSchema`, `zFilterRootSchema` and `type ContentFilter = z.infer<typeof zFilterGroup>`. `index.ts` re-exports the first three, so existing imports still work.
- `syncSchema.ts` produces:
  - `maxFilterCipherLength = 400_000`, `maxChangesPerRequest = 500`, `maxFiltersPerAccount = 5_000`, `maxCipherLengthPerAccount = 5_000_000`
  - `zFilterId`: matches `/^[A-Za-z0-9_-]{43}$/` (32 bytes as libsodium's default base64)
  - `zFilterRow`: `{ id, filterCipher: 24..400_000 chars, filterNonce: 1..255 chars, position: integer 0..1_000_000 }`
  - `zFilterChanges`: `{ add: zFilterRow[] (max 500), remove: zFilterId[] (max 500) }`
  - `type FilterRow`, `type FilterChanges`

- [ ] **Step 1: Write the failing tests**
  - `accepts a valid change request`
  - `rejects a cipher over 400,000 characters`, and accepts exactly 400,000
  - `rejects more than 500 additions or removals`
  - `rejects malformed ids`: 42 characters, 44 characters, and one containing `/`
  - `rejects negative and fractional positions`
  - `zFilterGroup rejects an unknown field`: `field: 'nope'`
- [ ] **Step 2:** Run `node --test test/content-filter-schema.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Create both files and update `index.ts`. `filterSchema.ts` imports `./schemas.ts`.
- [ ] **Step 4:** Run the test again, then `npm run check`. Expected: PASS and no new type errors.
- [ ] **Step 5:** Commit: `Add schemas for syncing content filters`

### Task 2: Table and queries

**Files:**
- Create: `src/lib/server/contentFilters.ts`
- Modify: `src/lib/server/database.ts`, `src/lib/server/user.ts` (`deleteUserAndData`)
- Test: `test/content-filter-server.test.ts`

**Interfaces:**
- Consumes: Task 1's limits and types.
- Produces:
  - `defineContentFilterTable(sequelize: Sequelize, UserTable: ModelCtor<Model<any, any>>): ModelCtor<Model<any, any>>`
  - `listContentFilters(table, userId: string): Promise<FilterRow[]>`, ordered by `position`, then `id`
  - `applyContentFilterChanges(sequelize, table, userId: string, changes: FilterChanges): Promise<'ok' | 'limit'>`
  - `UserContentFilterTable` in the result of `getSequelize()`

Decisions:
- Model name `UserContentFilter`. The primary key is `UserId` plus `id` (`STRING(64)`).
- Use `TEXT('medium')` on MySQL and MariaDB and plain `TEXT` elsewhere, because Sequelize logs a warning for sized `TEXT` on SQLite.
- In the transaction: delete removals, `bulkCreate` additions with `ignoreDuplicates: true`, then check the account's row count and `SUM(LENGTH(filterCipher))`. Roll back and return `'limit'` if either is exceeded. Writing first avoids SQLite lock upgrades. Convert the sum with `Number()`, since PostgreSQL and MySQL return strings.
- Only check the limits when `add` is not empty, so a user can always delete.

- [ ] **Step 1: Write the failing tests**, using a temporary SQLite file for each test and a minimal `User` model
  - `stores filters and lists them by position`
  - `adding a stored id again changes nothing`: the original cipher remains
  - `removing a missing id succeeds`
  - `two users can store the same id`, and removing one user's row leaves the other's
  - `going over 5,000 filters returns limit and stores none of the request`
  - `going over 5,000,000 characters returns limit and stores none of the request`
  - `a full account can still remove filters`
  - `two simultaneous saves both succeed`: `Promise.all` with different IDs, and both rows exist
- [ ] **Step 2:** Run `node --test test/content-filter-server.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement the module. Add the table to both return paths and the return type in `getSequelize()`. In `deleteUserAndData`, delete the user's rows inside the existing transaction, before the user row.
- [ ] **Step 4:** Run the test again, then `npm run check`. Expected: PASS and no new type errors.
- [ ] **Step 5:** Commit: `Store encrypted content filters per user`

### Task 3: Sync logic

**Files:**
- Create: `src/lib/filtering/syncPlan.ts`
- Test: `test/content-filter-sync.test.ts`

**Interfaces:**
- Consumes: `ContentFilter`, `FilterRow`, `FilterChanges`, `maxChangesPerRequest`.
- Produces:

```ts
export type IdentifiedFilter = { id: string; filter: ContentFilter };
export type RemoteFilter = { id: string; filter: ContentFilter | null }; // null: unreadable
export type SyncState = { account: string; ids: string[] };

export function filterToJson(filter: ContentFilter): string;
export function isSyncable(filter: ContentFilter): boolean; // has at least one condition
export function localChanges(local: IdentifiedFilter[], ids: string[]): {
	add: (IdentifiedFilter & { position: number })[];
	remove: string[];
};
export function mergeFilters(
	local: IdentifiedFilter[],
	remote: RemoteFilter[],
	ids: string[]
): { merged: IdentifiedFilter[]; ids: string[] };
export function batchChanges(changes: FilterChanges, maxCharacters?: number): FilterChanges[];
```

Decisions:
- `filterToJson` writes `type`, then `conditions`, each as `field`, `operator`, `values`, `note`. An empty or missing `note` is left out.
- `mergeFilters` starts from the account's rows in order and drops those in `ids` but not in `local` (deleted here). It then inserts filters in `local` but neither in `ids` nor the account (created here) at their local position.
- For an unreadable row, use the local copy if there is one, otherwise skip it.
- The returned `ids` are every account row that is readable or has a local copy, including rows about to be removed. That way a failed removal is retried.
- Uploads after a merge are `localChanges(merged, result.ids)`.
- `batchChanges` defaults to 450,000 characters of JSON and 500 entries, and puts every addition before the first removal.

- [ ] **Step 1: Write the failing tests**
  - `key order and an empty note do not change the JSON`
  - `first sync combines both lists and drops duplicates`
  - `a filter deleted on another device is removed and not uploaded`
  - `a filter deleted here is removed from the account`
  - `an edited filter keeps its position`
  - `the same filter edited on two devices keeps both versions`
  - `unchanged lists upload nothing`
  - `an unreadable row is skipped, never removed, and keeps its local copy`
  - `an interrupted upload finishes on the next sync`: apply only the first batch, then merge again. The final account equals the merged list, with no duplicates.
  - `switching accounts uploads nothing from the first one`: `mergeFilters([], remote, [])` gives exactly `remote` and no changes
  - `batches stay within 500 entries and the character limit`, with additions first
- [ ] **Step 2:** Run `node --test test/content-filter-sync.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement the functions.
- [ ] **Step 4:** Run the test again. Expected: PASS.
- [ ] **Step 5:** Commit: `Work out content filter changes between devices`

### Task 4: Route

**Files:**
- Create: `src/routes/api/user/filters/+server.ts`

**Interfaces:**
- Consumes: `zFilterChanges`, `listContentFilters`, `applyContentFilterChanges`.
- Produces: `GET` returns `{ filters: FilterRow[] }`. `POST` returns an empty 200, 400 with message `Invalid content filters` for a bad body, or 400 with message `Content filter limit reached`. Both return 401 without `locals.userId`.

- [ ] **Step 1:** Implement both handlers in the style of `src/routes/api/user/playlists/+server.ts`. JSON that cannot be parsed also returns the first 400.
- [ ] **Step 2:** Start the dev server with internal auth and a temporary SQLite database. Create an account and check with `curl`:

| Request | Expected |
|---|---|
| `GET` and `POST` without a session | 401 |
| `GET` on a new account | `{"filters":[]}` |
| `POST` one row, twice | 200 both times, and `GET` shows it once |
| `POST` with `not json`, and with a bad ID | 400 `Invalid content filters` |
| `POST` removing the row | 200, and `GET` is empty |
| Delete an account that has rows | No rows left in `UserContentFilters` |

- [ ] **Step 3:** Run `npm run check`, then commit: `Add an API route for content filters`

### Task 5: Client sync

**Files:**
- Create: `src/lib/api/backend/contentFilters.ts`, `src/lib/filtering/sync.ts`
- Modify: `src/lib/stores/filtering.ts`, `src/lib/stores/index.ts`, `src/lib/store.ts`, `src/routes/+layout.svelte`, `src/lib/i18n/locales/en.json`

**Interfaces:**
- Consumes: Task 3's functions, Task 4's responses, `encryptWithMasterKey`, `decryptWithMasterKey`, `getSecureHash`, `getRawKey`.
- Produces:
  - `contentFilterSyncStateStore: Writable<SyncState | undefined>`, persisted as `contentFilterSyncState`
  - `identifyFilters(filters: ContentFilter[]): Promise<IdentifiedFilter[]>`, which skips filters that are not syncable and drops duplicates
  - `getContentFiltersBackend(): Promise<RemoteFilter[]>`, which throws on any response that is not valid
  - `saveContentFiltersBackend(changes, onSaved: (saved: FilterChanges) => void): Promise<'ok' | 'limit'>`, which calls `onSaved` after each successful batch
  - `startContentFilterSync(): () => void`, which returns a stop function

Decisions:
- `account` in the sync state is `getSecureHash('content-filters-account', rawKey)`. It identifies the account without needing a username.
- A decrypted row is unreadable if decryption, JSON parsing or `zFilterGroup` fails, or if its recomputed ID differs from its row ID.
- A filter whose cipher is over 400,000 characters is left out. The others still upload, and the result is `'limit'`.
- **Full sync** (fetch, merge, upload) runs when `rawMasterKeyStore` gets a value, including a later login in the same tab, and when `disableSettingsSyncStore` turns off. Wait for `hydrateSettings()` first.
- **Upload only** runs one second after `filterContentListStore` changes, if a full sync has succeeded for this account since the app started. Otherwise it runs a full sync.
- Only one sync runs at a time. A change during a sync schedules another.
- Skip syncing if `isMaterialiousAccountActive()` is false or `disableSettingsSyncStore` is on. Check again after each wait, and stop if the master key has changed.
- If the state belongs to another account, merge with an empty local list and empty `ids`.
- The settings page edits filters in place, so comparing list references does not detect edits. Count store updates instead. If the count changed between reading and applying, merge again with the new list.
- Only set `filterContentListStore` if the merged IDs differ from the local ones, because setting it takes focus away from the settings inputs. Keep filters without conditions at the end of the list.
- Network errors and unexpected responses are ignored, and the next edit or start retries. On `'limit'`, show `layout.filter.syncLimit` once until an upload succeeds: "Some content filters are too large to sync. They still work on this device."

- [ ] **Step 1:** Add the store and the backend module.
- [ ] **Step 2:** Add `sync.ts`. Start it in `+layout.svelte`'s `onMount`, after `bookmarkletLoadFromUrl()`, and stop it on destroy.
- [ ] **Step 3:** Run `npm run check` and `npm test`. Expected: no new type errors, all tests pass.
- [ ] **Step 4:** With two browser profiles on the Task 4 server, check:
  - Different lists on both devices are combined on first login.
  - An edit and a deletion on one device appear on the other after a reload.
  - An edit made while the filters `GET` is throttled is kept.
  - An edit made offline uploads after going online and reloading.
  - Logging into a second account in the same tab shows only that account's filters.
  - With `GET /api/user/filters` blocked or returning 404, filters still work and no message appears.
  - Typing in a filter keeps focus, and the uploaded rows contain no readable filter text.
  - With settings sync off, no filter requests are sent.
- [ ] **Step 5:** Commit: `Sync content filters with the Materialious account`

### Task 6: Device switch and docs

**Files:**
- Modify: `src/lib/stores/filtering.ts`, `src/lib/stores/index.ts`, `src/lib/store.ts`, `src/lib/filtering/index.ts`, `src/lib/components/settings/Filters.svelte`, `src/lib/components/layout/ItemsList.svelte`, `src/lib/components/thumbnail/VideoThumbnail.svelte`, `src/routes/(app)/watch/[slug]/+page.svelte`, `src/lib/i18n/locales/en.json`, `docs/CONTENT-FILTERS.md`

**Interfaces:**
- Produces: `contentFiltersEnabledStore: Writable<boolean>`, default `true`, persisted as `contentFiltersEnabled`. Do not add it to `persistedStores`, which keeps it out of sync, exports and bookmarklets.

- [ ] **Step 1:** In `isItemFiltered`, return `false` after the "hide shorts" check when the store is `false`.
- [ ] **Step 2:** Add the switch at the top of `Filters.svelte`, labelled by `layout.filter.enabledOnDevice`: "Use content filters on this device". Copy the switch markup in `SettingsSync.svelte`.
- [ ] **Step 3:** Include the store in the `{#key}` blocks in `ItemsList.svelte` and the watch page. `visibleItems` in `ItemsList.svelte` must also depend on it and on the filter list, because `isItemFiltered` reads stores with `get()`.
- [ ] **Step 4:** Set the store to `true` where `ItemsList.svelte` and `VideoThumbnail.svelte` add a filter.
- [ ] **Step 5:** Add a "Syncing between devices" section to `docs/CONTENT-FILTERS.md` covering encryption, the switch, first sync and the limits.
- [ ] **Step 6:** Validate the changed components with the Svelte autofixer, then check in the browser:
  - Switching off shows hidden videos straight away on the home page and in watch page recommendations. Switching on hides them again.
  - "Hide shorts" works in both positions.
  - The other profile's switch does not change.
  - Hiding a channel while switched off turns the switch on.
- [ ] **Step 7:** Run `npm run check`, `npm run lint` and `npm test`. Expected: no new problems.
- [ ] **Step 8:** Commit: `Add a switch for content filters on each device`

### Before opening a pull request

- [ ] Repeat Task 2's tests against PostgreSQL and MySQL if they are available. Otherwise say in the pull request that they were not tested.
