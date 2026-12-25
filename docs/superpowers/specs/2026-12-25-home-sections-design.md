# Home sections: design

Status: built

Issue: [#1640](https://github.com/Materialious/Materialious/issues/1640)

Items marked **(call)** were decided by the author, not requested. Change any of them.

## Intent

Home should show what each person wants to see first, starting with the videos they have not
finished. Today it is only Popular on Invidious, and a redirect to Subscriptions on the YouTube engine.

## Goals

- Home is a page of sections: Continue watching, Subscriptions, Popular and Favourite channels.
- Every section can be shown, hidden and moved, including Popular.
- Both engines use the same page.

## Non-goals

- Channel categories (#1616), pinned playlists, items per section, hiding watched videos.
- Syncing favourite channels. They stay on the device, as now.

## Must not happen

- Home changes for someone who has not customized it.
- One slow or failing section blocks or breaks the others.
- Unfinished videos are revealed to the server beyond the progress and length it already stores.

## Approaches

- **A. Rows on top, full feed last: chosen.** Home still scrolls endlessly and the default
  looks the same as today. The last section behaves differently from the rest.
- **B. Every section is a short row.** More uniform, but home stops scrolling and changes for everyone.
- **C. Free-form widget grid.** Too much work, and awkward on phones and Android TV.

## Page

Changed after the first version, at the user's request: each section has a layout, and the look is
"Spotlight", chosen from three prototypes.

- Visible sections are shown in the saved order, each under a heading that links to the rest.
- A section is a spotlight, a row that scrolls sideways (with chevron buttons for a mouse), or a grid.
  Continue watching defaults to the spotlight, favourites and subscriptions to a row, Popular to a grid.
- The spotlight is one large video with a resume button and the next four beside it. On phones the
  next ones are a row to swipe. On Android TV there are three, so everything fits on the screen.
- On Android TV a link to the rest is the last card of a section, as remotes move card to card.
- A grid at the bottom loads more as you scroll where its source has pages. Above other sections it
  shows the first 12 videos and "See all", except Popular, which has no page to link to. **(call)**
- A grid can be limited to 1 to 10 rows. The number of videos follows the screen's columns, and a
  limited grid does not load more at the bottom.
- A row holds up to 20 videos. **(call)**
- Sections load separately, each with its own placeholder. Empty sections are hidden. A failed one
  shows a short error with a retry button. **(call)**
- A feed built on the device starts empty, so it counts as loading until its channels are fetched.
- If nothing can be shown, home is the current logo and search page. Android TV keeps its current
  redirects in that case.

## Sections

| Section | Source | See all | Default |
|---|---|---|---|
| Continue watching | Watch history, unfinished only | History, filtered to unfinished | Shown |
| Favourite channels | Loaded subscription feed, favourites only | Subscriptions | Shown |
| Subscriptions | Subscription feed | Subscriptions | Shown |
| Popular | Invidious popular feed | None | Hidden |

- **Popular is not available on the YouTube engine**, which has no such feed. It is left out of the
  list there, and its saved position is kept for when the user switches back.
- A video is unfinished when at least 10 seconds were watched and more than 10 seconds remain.
  The player already uses the second limit when resuming. Live videos are excluded. **(call)**
- Continue watching needs watch history and "save playback position". If either is off, Customize
  says so next to the section. **(call)**

## Customizing

- A Customize button on home opens a dialog listing the sections, each with a switch and up/down
  buttons. No drag and drop, so it works with a keyboard and a TV remote. **(call)**
- The same list is in Settings, under Interface.
- Saved as one setting, `homeSections`: an ordered list of section ids with an on/off flag and a layout. Unset
  means the defaults above. It syncs, exports and can be preset like other settings.
- Unknown ids are ignored. Sections added in later versions appear hidden at the end.

## Navigation

On the YouTube engine, Home points to `/` and Subscriptions gets its own menu entry. A saved default
page of `/subscriptions` still opens Subscriptions.

## Watch history

- `GET /api/user/history` accepts `unfinished=true` and filters on the stored progress and length.
  The client filters again, since an older server ignores the parameter.
- Local history applies the same rule before paging.
- **Fix:** the server treats page 1 as the second page, so scrolling history skips entries 101-200.
  Pages count from 1, and a missing page means the first.
- **Fix:** a playlist's "resume last watched" counts pages from 0. With local history that returns
  nothing, so it always starts at the first video. It will count from 1 like the others.
- **Fix:** "Mark as watched" saves a progress of 1 second. It will save the full length. Videos
  marked earlier are already excluded by the 10 second minimum.

## Testing

- Unit tests: the unfinished rule, reading saved sections (unset, unknown, missing, engine
  without Popular), choosing the last section, and history page offsets.
- By hand: both engines, signed in and out, Popular disabled, phone width, and Android TV remote
  movement between rows.

## Left to the builder

- Component and file layout, and translations for the new text.
- The same video can appear in two sections, so element ids and the "return to last video" position
  must be unique per section.
