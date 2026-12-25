# Content filter sync: design

Status: approved

Issue: [#1657](https://github.com/Materialious/Materialious/issues/1657)

Items marked **(call)** were decided by the author, not requested. Change any of them.

## Intent

People should not have to rebuild their content filters on every device. The filter list is stored
encrypted in the Materialious account, and each device chooses whether to apply it.

## Goals

- One filter list per Materialious account, shared by all of its devices.
- An on/off switch on each device. The switch never syncs.
- The server only stores ciphertext and cannot read filters.
- Each filter is its own encrypted row.
- An out-of-date device cannot overwrite or bring back filters changed elsewhere.

## Non-goals

- Several named lists, or switching individual filters on and off.
- Live updates between open devices. The list is fetched when the app starts or the user logs in.
- Changing the filter format or the existing "hide shorts" setting.

## Must not happen

- A user loses an existing list when they first sync.
- A filter that fails to decrypt or validate is deleted by the device that could not read it.
- One account's filters are uploaded to another account used on the same device.

## Constraints

- The key-value storage cannot be used: it allows 3,000 characters in a `STRING` column.
- Request bodies are limited to 512K by default (`BODY_SIZE_LIMIT` in adapter-node).
- SQLite, PostgreSQL, MySQL and MariaDB are supported. Plain `TEXT` holds only 64KB on MySQL.

## Approaches

- **A. One row for the whole list, last save wins.** Least code, but a stale tab can silently wipe
  newer filters.
- **B. One row for the whole list, with a revision.** Safe, but a stale edit is rejected and lost.
  Chosen at first, then replaced by C.
- **C. One row per filter: chosen by the user.** Edits to different filters never collide, and only
  changed filters are uploaded. Large imports need batching.

## Server

New table `UserContentFilter`, created by the existing `sync()` at startup:

| Column | Type |
|---|---|
| `UserId` | References the user. Primary key together with `id` |
| `id` | `STRING`, a keyed hash of the filter made on the client |
| `filterCipher` | `TEXT('medium')` |
| `filterNonce` | `STRING` |
| `position` | `INTEGER`, display order only |

`id` is `getSecureHash` of the filter's JSON, written with a fixed key order, using the master key.
Subscriptions also use a client-side hash as their ID. The server cannot work out the filter from it,
and the same filter always gets the same ID, so filters need no new field and duplicates cannot be
stored. **(call)**

`filterCipher` is `TEXT('medium')` because one filter can hold thousands of values.

`deleteUserAndData` also deletes these rows.

New route `/api/user/filters`. Both methods return 401 without a session.

- `GET` returns every row, ordered by `position`.
- `POST` takes `{ add: [{ id, filterCipher, filterNonce, position }], remove: [id] }`, checked with
  zod, and applies it in one transaction. Adding a stored ID or removing a missing one does nothing,
  so a request can safely be retried.

Limits **(call)**: 400,000 characters per `filterCipher`, 500 entries each in `add` and `remove`,
and 5,000 filters and 5 million ciphertext characters per account. Going over returns 400.

## Client

Each filter is encrypted with `encryptWithMasterKey`. After decrypting, it is validated with
`zFilterGroup` before use.

Each device remembers which account its list belongs to and the filter IDs it last synced. Comparing
its list with those IDs shows what was added and removed on this device.

At start or login, the device fetches the account's filters, removes the ones deleted here, and adds
the ones created here. The result becomes the device's list, and only the differences are uploaded.

- **First sync:** there are no remembered IDs, so the device's and the account's filters are combined.
- **Deleted on another device:** the filter disappears here too and is not uploaded again.
- **Editing a filter** removes the old row and adds a new one at the same position.
- **Same filter edited on two devices:** both versions are kept, and the user can delete one.
- **Last synced with another account:** the device's list is replaced by this account's filters.
  **(call)**

Also:

- Edits upload one second after the last change. **(call)**
- Uploads are split into requests that stay under the 512K body limit, with additions sent before
  removals. If one fails, the remembered IDs cover only what succeeded and the rest is retried at the
  next start or edit.
- URL auto-update still replaces the whole list. If the URL's content is unchanged, the IDs match and
  nothing is uploaded.
- A filter with no conditions does nothing, so it stays on the device until it has one. **(call)**
- A row that cannot be decrypted or validated is ignored and left in the account.
- If a limit is reached, the filters keep working on the device and the user is told they did not
  sync.
- The existing "disable settings sync" switch also stops filter sync. **(call)**
- Without a Materialious account, filters stay on the device as they do now.

## Device switch

A switch at the top of the filter settings: "Use content filters on this device". It is on by default
and is left out of settings sync, exports and bookmarklets.

When it is off, `isItemFiltered` skips the filter list. "Hide shorts" still applies. Visible lists
update as soon as the switch changes.

Hiding a channel or video from its menu while the switch is off turns it back on, so the action has a
visible effect. **(call)**

## Testing

- Automated, in the existing `node --test` suite: working out additions and removals, each sync case
  above, stable IDs, splitting uploads, and zod limits. This logic is kept in a module without Svelte
  imports so it can be tested directly.
- Against a running SQLite server: adding, removing, repeating a request, two devices saving at once,
  going over each limit, no session, and account deletion.
- `docs/CONTENT-FILTERS.md` gets a short section on syncing and the device switch.
- PostgreSQL and MySQL are checked by hand if they are available. Otherwise the pull request says
  they were not tested.

## Left to the builder

File names, translation keys and how the client module is split up.
