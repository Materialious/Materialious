# Feed categories: design

Status: approved, built

Issue: [#1616](https://github.com/Materialious/Materialious/issues/1616)

Items marked **(call)** were decided by the author, not requested. Change any of them.

## Intent

People with many subscriptions lose the videos they care about in one long feed. Categories group
channels, and the subscriptions page can show one group at a time.

## Goals

- Works with whichever subscription feed the user already uses: Invidious, Materialious or this
  device.
- Loads a few pages of that feed, then separates the loaded videos by category in the frontend.
- The "All" view stays as it is today.

## Non-goals

- Fetching a separate feed for each category, or searching back until a category has videos.
- Rules for individual videos, such as a minimum length. **(call)**
- RSS export of a category. The server cannot read encrypted subscriptions, so this needs its own
  issue. **(call)**

## Must not happen

- Someone without categories sees extra requests or a changed page.
- An empty category looks like a broken feed.
- Changing categories subscribes to or unsubscribes from a channel.

## Approaches

- **A. Load a few pages, then filter them in the frontend: chosen by the user.** One code path for
  every feed, and switching is instant. A category of quiet channels may show few videos.
- **B. Keep fetching until the category fills a page.** Fuller categories, but many requests to the
  Invidious instance for quiet channels.
- **C. Fetch each channel in the category.** Complete, but slow, and it bypasses the user's
  preferred feed.

## Loading

- `getFeed` already picks the preferred feed, so it does not change.
- Page 1 (100 videos) loads and appears as it does now.
- If any category exists, pages 2 and 3 then load in the background, one after the other. **(call)**
  Loading stops early if a page is empty.
- The pages go into the existing `feedCacheStore.subscription`, and `subscriptionFeedPagesStore` is
  updated, so existing refreshes and "All" include them.
- Background loading and scrolling share one page loader, so no page is loaded twice.
- That loader lives outside the subscriptions route. The [home sections
  design](2026-12-25-home-sections-design.md) also shows this feed and can reuse it. Home itself
  does not show categories.
- If a background page fails, the videos already loaded stay and scrolling tries again.

## Showing categories

Shown above the feed only when a category exists:

    [ All ] [ Music ] [ Tech ] [ Uncategorised ]

- A category shows loaded videos whose `authorId` belongs to it, in the feed's order. Content
  filters still apply.
- "Uncategorised" shows videos from channels in no category.
- Categories scroll endlessly like "All". Each time, pages load until something from the category
  shows, up to 10 pages in a row. **(call)**
- If nothing is found, the page says there are no recent videos in this category.
- The selected category is remembered until the app closes, so going back from a video returns to
  it. If it is deleted, "All" is selected. **(call)**
- Switching category ends bulk selection. **(call)**
- The row scrolls sideways on small screens.
- Android TV: up from the grid goes to the selected category, down returns to the videos, and left
  from the first one opens the menu. Popups can be used and closed with the remote.

## Managing categories

- **Manage subscriptions page:** a category button on each channel opens the same menu as the
  subscribe button. Selected channels can be changed together with bulk actions. The list can be
  filtered by category, and the chosen category renamed or deleted.
- **Subscribe button:** when subscribed, a menu with a checkbox for each category and "New
  category".
- **Video menu:** "Categories" opens the same options for the video's channel.
- A channel can be in several categories.
- Names are trimmed, 1 to 50 characters, and unique ignoring case. **(call)**
- Categories are listed in the order they were created. **(call)**
- Deleting a category asks first and leaves subscriptions alone.
- Unsubscribing keeps the channel's categories, so subscribing again restores them. **(call)**

## Storage

New Dexie table `categories`, added in the next database version:

| Field | Purpose |
|---|---|
| `id` | Random ID, so renaming is safe |
| `name` | Shown to the user |
| `channelIds` | Channels in the category |
| `created`, `updated` | Order, and choosing the newer copy when merging |

Categories hold only channel IDs, so they apply to whichever account is in use.

Device transfer includes categories: the newer name wins and the channels are combined. The field is
optional, so transfers with older versions still work.

## Sync

With a Materialious account, categories are kept in its key-value storage as one encrypted entry,
`channelCategories`. The user asked for this instead of a new table.

- Each device remembers the copy it last synced. Comparing with it shows what changed here, so
  deletions carry over and an out-of-date device cannot undo them.
- Synced at start, at login and one second after an edit. The first sync combines both lists.
- A device last synced with another account takes this account's categories.
- An unreadable or failed response never counts as an empty account. The edit stays on the device
  and is sent later.
- The "sync settings" switch also stops this. **(call)**
- The entry may hold 60,000 characters, roughly 1,600 channels. Other keys keep the 3,000 limit.
- `valueCipher` was `VARCHAR(255)`, so PostgreSQL and MySQL are migrated to `TEXT`. SQLite never
  enforced the limit and is left alone.
- Two devices saving within the same moment can lose one of the edits, as the storage has no
  revisions.

## Testing

- Automated, in the existing `node --test` suite: filtering by category, "Uncategorised", channels
  in several categories, name rules, merging transfers and merging synced changes. This logic is kept free of Svelte
  imports.
- By hand: Invidious, Materialious and on-device feeds, no categories, an empty category, a failed
  background page, returning from a video, a phone-sized screen and Android TV.

## Left to the builder

File names, translation keys and component layout, following existing patterns.
