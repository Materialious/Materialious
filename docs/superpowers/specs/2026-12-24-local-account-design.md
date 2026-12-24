# Local account and device transfer: design

Status: awaiting approval

Items marked **(call)** were decided by the author, not requested. Change any of them.

## Intent

Materialious should be fully usable without logging in to Materialious or Invidious.
History, subscriptions, favourites and playlists live on the device in Dexie. Scanning a
QR code copies them between two devices.

## Goals

- Subscriptions, the subscription feed and playlists work with no login, on both engines.
- One scan merges two devices' local data in both directions.
- Works on static web, self-hosted web, desktop, Android and Android TV, with nothing to host.

## Non-goals

- Ongoing sync. Devices are independent after a copy; scan again to refresh.
- Copying settings, Invidious logins or Materialious credentials. **(call)** Settings
  already have export/import, and logins should not travel with viewing data.
- Moving local data into a Materialious or Invidious account on login. **(call)** Local data
  stays on the device, unused, and returns after logout, as history does today.
- Changing `PUBLIC_REQUIRE_AUTH`. Those instances still require login.

## Must not happen

- A link someone sends you copies your history without you agreeing to it.
- A failed or partial copy damages existing data.
- Existing local history or subscriptions are lost in the upgrade.

## Current state

| Data | Without a login today |
|---|---|
| History | In Dexie, capped at 1,000 |
| Favourite channels | In Dexie |
| Subscriptions and feed | In Dexie with the YouTube engine; Invidious login required otherwise |
| Playlists | Not available |

## Approaches

**Transfer**

- **A. WebRTC, peers found through public relays: chosen by the user.** Works on every
  platform with no hosting, and one scan merges both ways. Adds a dependency, both devices
  must be open, and some strict networks block it.
- **B. Encrypted upload to a Materialious server.** Reliable, but excludes static and
  standalone users, who need this most.
- **C. Animated QR codes.** Offline, but one-way, needs a camera on the receiver, and a full
  history could take over 100 codes.

**Local storage:** extend the existing Dexie database. A second database or a fake local
"user" would mean migrating data that already works.

## Part 1: local storage

Ships on its own.

### Where data goes

One function decides the provider, replacing the scattered login checks:

| Data | Provider |
|---|---|
| History, playlists | Materialious if logged in, otherwise local |
| Subscriptions, YouTube engine | Materialious if logged in, otherwise local |
| Subscriptions, Invidious engine | Invidious if logged in, then Materialious if logged in, otherwise local |

- Both engines share one local subscription list.
- With an Invidious login on the Invidious engine, Invidious playlists still appear beside
  local or Materialious ones, as they do today.
- Behaviour change **(call)**: a Materialious user on the Invidious engine with no Invidious
  login now gets their Materialious subscriptions instead of a disabled button.

### Dexie

Version 6 adds `playlists`, keyed by `playlistId`. Existing tables are unchanged. Each record
holds title, created and updated times, and its videos. IDs are `local-<uuid>`, and every
playlist entry has its own UUID so duplicates of a video can be removed individually.
Updates run in a transaction.

On web, request persistent storage on the first local subscription or playlist, so the
browser is less likely to evict the data. Carry on if refused. **(call)**

### Feed on the Invidious engine

Browsers cannot read YouTube's RSS across origins, and Invidious users may not want to contact
YouTube, so the feed uses the instance's channel videos endpoint on every platform. It reuses
the existing queue, one-second spacing, cooldown, backoff and `subscriptionFeed` table. Only
the per-channel fetch differs. Rate-limit state is kept separately for YouTube and for each
instance, so one being limited does not stop the other.

### Interface

- Remove the login redirect from Subscriptions and Manage subscriptions.
- Always show Playlists in navigation. Show Subscriptions on the Invidious engine; on the
  YouTube engine Home is already the subscription feed.
- Enable Subscribe, favourites, add-to-playlist, and subscription and playlist import/export
  without a login.
- Label local playlists "This device" and offer that as a choice when creating one. Local
  playlists are private and hide the share action.

## Part 2: device transfer

### What the user sees

A new settings tab, "Copy to another device", also available on Android TV. It is hidden while
logged in to Materialious, where Quick Connect already covers this. **(call)**

```
Copy to another device

        [ QR code ]          Open in:  (App) (Browser)

  Or enter this code:  7K3M-Q9TX-2HVB-R4WD
  Expires in 4:52. Keep both devices open.

  ------------------------------------------------
  Have a code from another device?
  [ Code or link                      ] [Connect]
```

Once connected, both devices show:

```
  Connected to "Firefox on Linux"

  This device:   412 history, 38 subscriptions, 3 playlists
  Other device:  120 history, 51 subscriptions, 1 playlist

  Both devices will end up with everything.
                              [Cancel] [Merge]
```

Nothing except the device label and counts is sent until **both** sides press Merge.

### Code and link

- The secret is 16 random characters from the existing Quick Connect alphabet (80 bits),
  valid for five minutes and one transfer.
- App link: `materialious-auth://link#<code>`. Android and desktop already register this
  scheme. The existing link handler must recognise it before its Invidious login handling.
- Browser link: `<origin>/#transfer=<code>`, offered when the code is shown by a web instance. The
  fragment never reaches the server. Web defaults to Browser; apps offer App only.
- There is no separate page. Both links open Settings on the transfer tab. The code is read before
  any redirect, so a brand-new device keeps it. Instances that require login still redirect to login.
- Phones can scan inside Settings. `@capacitor/camera` opens the phone's camera app to take a photo,
  and `jsqr` reads the code from it, so the app needs no camera permission. The phone's own camera
  app can also open the link, and the code can always be typed.

### Connection

- Trystero with its Nostr strategy, loaded only when a transfer starts (about 46 KB). Pin the
  version.
- Room ID and password are derived from the code with separate hashes, so the code itself is
  not used as the room name. Use no stored identity and accept one peer only.
- Relays see both IP addresses and encrypted handshakes, never the data. Use Cloudflare's
  STUN server instead of the default list, which includes Google. **(call)**
- No TURN server, so strict networks can fail. Trystero's docs estimate 10-15% of
  connections. The error suggests putting both devices on the same Wi-Fi.

### Data and merging

The payload is versioned JSON, validated with zod and limited to 10 MB. Dates are numbers and
image URLs must be http(s). An unknown version asks the user to update Materialious.

| Data | Rule |
|---|---|
| History | Per video, the most recently watched entry wins; newest 1,000 kept |
| Subscriptions | Union. New ones are marked as never fetched so the feed fills in |
| Favourites | Union, keeping the earliest date |
| Playlists | Union by ID. For the same playlist, the newer title and order win and missing entries are appended |

- If either device has history turned off, history is skipped in both directions. **(call)**
- Deletions are not tracked, so something deleted on one device returns if the other still
  has it. The confirmation's "both devices will end up with everything" covers this.
- Each device validates everything, then writes in one Dexie transaction. A dropped
  connection leaves it either unchanged or fully merged, and repeating a merge is harmless.
- "Finished" appears only after both devices confirm their write. Otherwise the message says
  which side is unconfirmed and suggests running it again.

## Testing

- Automated: provider selection, code and link parsing, payload validation, and merge rules
  (repeat merges, conflicts, the history cap, history turned off).
- Automated where practical: Dexie upgrade from version 5 with existing data.
- By hand: transfers between two browsers, desktop to Android, and Android TV to phone;
  declining on either side; closing one device mid-transfer.

## Check first in part 2

1. Scanning works on a real Android phone.
2. Trystero connects inside the Android WebView and Electron.
3. History thumbnails load when the other device used a different Invidious instance.

## Left to the builder

File layout, function names, wording and translations, following existing patterns.
