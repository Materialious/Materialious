# Subscription accounts and feed source: design

Status: approved

Issue: [#2133](https://github.com/Materialious/Materialious/issues/2133). Builds on the
[local account design](2026-12-24-local-account-design.md).

Items marked **(call)** were decided by the author, not requested. Change any of them.

## Intent

People using the Invidious engine should be able to subscribe and keep history with any mix of
Invidious, Materialious and no login, and choose where that data goes.

Commit `8e6e820e` already lets them do this without an Invidious login. This adds saving to both
accounts, the settings to control it, and a choice of feed source.

## Goals

- Logged in to both: subscribing and unsubscribing apply to both by default.
- Logged in to one: only that account is used. Logged in to neither: this device is used.
- Where subscriptions are saved, whether Invidious receives history, and where local
  subscription videos come from are all configurable.

## Non-goals

- Combining two lists into one view, or matching them automatically.
- Retrying failed saves in the background.
- Showing Invidious history. Its API returns video IDs without titles or progress.
- Changing where subscriptions are saved on the YouTube engine. **(call)**

## Must not happen

- The two accounts drift apart without the user being told.
- Copying removes a subscription.
- An Invidious user's device contacts YouTube for the feed without them choosing it.

## Approaches

- **A. Save to both straight away: chosen by the user.** Small change to the existing provider
  function. A failed second save is reported, not retried.
- **B. Save to one and sync through a stored queue.** Copes better with unreliable instances, but
  needs a new table, retry rules and handling for logouts and instance changes.

Syncing on the Materialious server is not possible: subscriptions are encrypted and it cannot
read them.

## Where subscriptions go

The provider function returns one main account and any others to update. Lists, subscribed state
and the feed always come from the main account.

On the Invidious engine:

| Setting | Main | Also updated |
|---|---|---|
| All logged-in accounts (default), both logged in | Invidious | Materialious |
| All logged-in accounts, one logged in | That account | None |
| All logged-in accounts, none logged in | This device | None |
| Invidious only | Invidious | None |
| Materialious only | Materialious | None |
| This device only | This device | None |

- If the chosen account is not logged in, the default applies. **(call)**
- An Invidious login for a different instance counts as not logged in. **(call)**
- Changing the setting moves nothing. Existing subscriptions stay where they are. **(call)**

### Saving and failures

- Save to the main account first. If that fails, stop, and the button reverts as it does today.
- If the second account fails, the button keeps its new state and a message names the account.
- Materialious subscribe, unsubscribe and list requests must report failures. Today they are
  ignored, and a failed list looks like an empty one.
- Only the main account triggers a feed fetch for the channel.
- Importing a file saves to the same accounts, with one summary of failures rather than a message
  per channel. **(call)**

### Copy missing subscriptions

Shown on the Invidious engine when logged in to both, whatever the setting. **(call)**

1. Read both lists. Stop if either fails.
2. Confirm with counts, such as "Add 12 to Materialious and 3 to Invidious?"
3. Add the missing channels, a few at a time, then report how many were added and how many failed.

It only adds, so running it again is safe. It can bring back a channel that was unsubscribed from
on only one account.

## History

- Main copy: Materialious if logged in, otherwise this device. Unchanged.
- "Send watch history to Invidious", on by default, applies whenever logged in to Invidious.
- **Behaviour change:** people logged in to both start sending history to Invidious.
- Turning off watch history stops both. Failures sending to Invidious are ignored, because the main
  copy is safe and progress is saved repeatedly. **(call)**

## Feed source

"Local subscription videos from" offers the Invidious instance (default) or YouTube RSS. It applies
on the Invidious engine when the main account is this device or Materialious. An Invidious main
account keeps using the instance's own feed.

- Offered only where YouTube RSS can be read: desktop, Android, self-hosted web and the companion
  extension. Elsewhere the instance is always used, even if a synced setting says RSS.
- The setting's description says that RSS contacts YouTube.
- Rate-limit state follows the source in use, not the engine.
- RSS has no video lengths, and its thumbnails must still follow the user's image proxy settings.
- The existing feed size, cooldown and concurrency settings also appear on the Invidious engine
  when this feed is in use. **(call)**

## Settings

| Setting | Place | Default |
|---|---|---|
| Save subscriptions to | Account, "Accounts and sync" | All logged-in accounts |
| Send watch history to Invidious | Account, "Accounts and sync" | On |
| Copy missing subscriptions | Account, "Accounts and sync" | Button |
| Local subscription videos from | Engine, "Feed" | Invidious instance |

The Account tab appears when logged in to either account.

The three stored settings join settings export, sync and `docs/SETTINGS.md`. Changing where
subscriptions are saved, or the feed source, refreshes the feed.

## Testing

- Automated: every row of the account table on both engines, unavailable choices, a login for
  another instance, feed source selection, and working out which channels are missing.
- By hand: subscribe and unsubscribe with each login combination, a failing second account, copying
  between accounts, and both feed sources on desktop, Android and static web.

## Left to the builder

File layout, setting keys, wording and translations, following existing patterns.
