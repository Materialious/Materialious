# Materialious Settings

Set the environment variable for your deployment to a JSON object containing the defaults you want to override.

| Environment variable | Deployment |
| --- | --- |
| `PUBLIC_DEFAULT_SETTINGS` | [Materialious Full](./DOCKER-FULL.md#overwriting-materialious-defaults) |
| `VITE_DEFAULT_SETTINGS` | [Static Docker image](./DOCKER.md#overwriting-materialious-defaults) |

```json
{"themeColor": "#2596be", "region": "US", "autoPlay": false}
```

Keep the JSON on one line for the static Docker image. Use JSON booleans (`true` and `false`) for
switches. If both variables are set, `PUBLIC_DEFAULT_SETTINGS` takes precedence. To generate a
starting point, open **Settings → Export/Import** and select **Export to clipboard** under **Settings**.

Materialious applies these overrides when it first initializes instance defaults for a local
profile. After that, the profile uses its saved preferences. Use a fresh browser profile to try a
change to the defaults.

## TOC

- [Theme](#theme)
  - [Dark mode / Light mode](#dark-mode--light-mode)
  - [Color](#color)
  - [AMOLED](#amoled)
  - [Advanced theming](#advanced-theming)
  - [Border radius](#border-radius)
- [Interface](#interface)
  - [Search suggestions](#search-suggestions)
  - [Search and watch history](#search-and-watch-history)
  - [Region](#region)
  - [Letter case for titles](#letter-case-for-titles)
  - [Auto expand comments](#auto-expand-comments)
  - [Auto expand description](#auto-expand-description)
  - [Auto expand chapters](#auto-expand-chapters)
  - [Watch on YouTube button](#watch-on-youtube-button)
  - [Hide Shorts](#hide-shorts)
  - [Default page](#default-page)
  - [Home sections](#home-sections)
  - [Translation and navigation](#translation-and-navigation)
- [Player](#player)
  - [Autoplay video](#autoplay-video)
  - [Always loop video](#always-loop-video)
  - [Proxy videos](#proxy-videos)
  - [Save playback position](#save-playback-position)
  - [Theatre mode by default](#theatre-mode-by-default)
  - [Fit screen by default](#fit-screen-by-default)
  - [Autoplay next by default](#autoplay-next-by-default)
  - [Automatic sleep timer](#automatic-sleep-timer)
  - [Default video quality](#default-video-quality)
  - [Default playback speed](#default-playback-speed)
  - [Default language](#default-language)
  - [Default subtitle language](#default-subtitle-language)
  - [Subtitle settings](#subtitle-settings)
  - [Captions enabled by default](#captions-enabled-by-default)
  - [Miniplayer enabled](#miniplayer-enabled)
  - [Preferred volume](#preferred-volume)
- [Content filters](#content-filters)
- [Return YouTube Dislikes](#return-youtube-dislikes)
  - [Return YouTube Dislikes instance](#return-youtube-dislikes-instance)
- [SponsorBlock](#sponsorblock)
  - [SponsorBlock enabled](#sponsorblock-enabled)
  - [SponsorBlock instance](#sponsorblock-instance)
  - [SponsorBlock categories](#sponsorblock-categories)
  - [Display toast](#display-toast)
- [DeArrow](#dearrow)
  - [DeArrow enabled](#dearrow-enabled)
  - [DeArrow instance](#dearrow-instance)
  - [DeArrow thumbnail instance](#dearrow-thumbnail-instance)
  - [DeArrow titles only](#dearrow-titles-only)
- [Settings that require a Materialious backend](#settings-that-require-a-materialious-backend)
  - [Backend and subscriptions feed](#backend-and-subscriptions-feed)
  - [Playback fallback](#playback-fallback)
  - [Android](#android)
- [Legacy settings](#legacy-settings)

---

## Theme

### Dark mode / Light mode

Set `true` for dark mode, `false` for light mode, or `"auto"` to follow the device. Defaults to
`"auto"`.

```json
{"darkMode": true}
```

### Color

Sets the theme color using a hexadecimal value.

```json
{"themeColor": "#ff0000"}
```

### AMOLED

Uses the AMOLED preset in dark mode: pure black surfaces with outlined buttons, cards
and menus. It keeps the accent from `themeColor`. Disabled by default.

```json
{"amoledTheme": true}
```

### Advanced theming

Overrides individual theme colors with hex values. See the
[supported CSS properties](../materialious/src/lib/shared/theme.ts).

```json
{
  "advancedTheming": {
    "--primary": "#2596be",
    "--on-primary": "#ffffff"
  }
}
```

Colors set directly apply in both modes. To use different colors in each, put them under `light` and
`dark`:

```json
{
  "advancedTheming": {
    "light": {"--primary": "#00658a"},
    "dark": {"--primary": "#7bd0ff"}
  }
}
```

### Border radius

Sets the corner radius in `rem`. The options in Settings are `0`, `0.25`, `0.5`, and `1`. The default is `0.5`.

```json
{"borderRadius": 0.25}
```

---

## Interface

### Search suggestions

Shows search suggestions as you type. Enabled by default.

```json
{"searchSuggestions": true}
```

### Search and watch history

| Key | Default | What it does |
| --- | --- | --- |
| `searchHistoryEnabled` | `false` | Saves past queries and suggests them while searching. |
| `watchHistoryEnabled` | `true` | Records watched videos and shows them in History. |
| `invidiousHistoryEnabled` | `true` | Also sends watched videos to Invidious when logged in to it. Needs `watchHistoryEnabled`. |

### Subscriptions

| Key | Default | What it does |
| --- | --- | --- |
| `subscriptionTarget` | `"all"` | Where subscriptions are saved when using Invidious: every logged-in account (`"all"`), or only `"invidious"`, `"materialious"` or this device (`"local"`). An account that isn't logged in falls back to `"all"`. |
| `localFeedSource` | `"invidious"` | Where subscription videos come from when using Invidious without its own feed: the instance (`"invidious"`) or YouTube RSS (`"youtube"`). RSS needs the apps, a Materialious backend or the browser companion. |

### Region

Specifies the YouTube content region using a supported two-letter country code. Unsupported codes
fall back to `US`. See the [supported regions](../materialious/src/lib/regions.ts).

```json
{"region": "US"}
```

### Letter case for titles

Controls the letter case for video titles. Use `original`, `uppercase`, `lowercase`,
`sentence case`, or `title case`. The default is `original`.

```json
{"forceCase": "uppercase"}
```

### Auto expand comments

Automatically expands the comments section. Enabled by default.

```json
{"autoExpandComments": true}
```

### Auto expand description

Automatically expands the video description. Disabled by default.

```json
{"autoExpandDesc": true}
```

### Auto expand chapters

Automatically expands the chapters list. Disabled by default.

```json
{"autoExpandChapters": true}
```

### Watch on YouTube button

Shows a "Watch on YouTube" button on the watch page. Disabled by default.

```json
{"watchOnYouTubeButton": true}
```

### Hide Shorts

Hides Shorts from Invidious video lists. Disabled by default.

```json
{"hideShorts": true}
```

### Default page

Sets the default landing page when opening Materialious. Use `/` for Home or `/history` for History.
On Invidious, `/subscriptions` and `/playlists` require sign-in.
The page also opens after setup or sign-in. Reloading Home stays on Home, and unknown pages open Home.

```json
{"defaultPage": "/history"}
```

### Home sections

Sets what Home shows, in order. Sections that are left out are hidden. By default Home
shows every section except `popular`, which the YouTube backend does not have.

The sections are `continueWatching`, `favourites`, `subscriptions` and `popular`.

`layout` is `spotlight` for one large video with the next ones beside it, `row` for one line that
scrolls sideways, or `grid`. It defaults to `spotlight` for `continueWatching`, `row` for
`favourites` and `subscriptions`, and `grid` for `popular`. A grid at the bottom of Home keeps loading as you
scroll. Above other sections, it shows the first videos and links to the rest.

`maxRows` limits a grid to 1 to 10 rows, wherever it is on Home.

```json
{"homeSections": [{"id": "continueWatching", "enabled": true, "layout": "spotlight"}, {"id": "popular", "enabled": true, "layout": "grid"}]}
```

### Translation and navigation

| Key | Default | What it does |
| --- | --- | --- |
| `preserveTranslation` | `false` | Lets Invidious choose the response language by omitting the app's language hint. |
| `showMobileBackButton` | `false` | Shows back and forward buttons in the mobile toolbar. |
| `customTitleBar` | `true` | Uses Materialious's title bar on supported Electron builds. Set to `false` for the system title bar. |

---

## Player

### Autoplay video

Starts playback when a video opens. Enabled by default.

```json
{"autoPlay": false}
```

### Always loop video

Loops the current video automatically. Disabled by default.

```json
{"alwaysLoop": false}
```

### Proxy videos

Requests proxied video streams from Invidious or Invidious Companion. Enabled by default. Client and
instance support determine whether direct playback is available.

```json
{"proxyVideos": true}
```

### Save playback position

Saves the playback position of videos. Enabled by default.

```json
{"savePlaybackPosition": true}
```

### Theatre mode by default

Enables theatre mode automatically when opening a video on the web or desktop app. Disabled by default.

```json
{"theatreModeByDefault": true}
```

### Fit screen by default

Enables in-window fullscreen automatically when opening a video on the web or desktop app. Disabled by
default.

```json
{"fitScreenByDefault": false}
```

### Autoplay next by default

Automatically plays the next recommended video when the current video ends outside a playlist and the
queue is empty. Disabled by default.

```json
{"autoplayNextByDefault": true}
```

### Automatic sleep timer

Pauses playback and asks whether you're still watching after a period without any mouse, touch,
keyboard, remote or media key activity. Disabled by default. Changing video yourself also counts as
activity, and it waits while a manual sleep timer is running.

- `autoSleepVideos` pauses before the next video once this many have autoplayed in a row from the
  queue, a playlist or recommendations. Defaults to `3`.
- `autoSleepMinutes` pauses after this many minutes of inactivity, even partway through a video.
  Defaults to `120`.

Set either limit to `0` to turn it off.

```json
{"autoSleepEnabled": true, "autoSleepVideos": 3, "autoSleepMinutes": 120}
```

### Default video quality

Sets the preferred video quality. The default, `"auto"`, uses adaptive quality. The fixed resolution
options are `"144"`, `"240"`, `"360"`, `"480"`, `"720"`, `"1080"`, `"1440"`, and `"2160"`.

```json
{"defaultQuality": "1440"}
```

### Default playback speed

Sets the default playback speed as a number. The player offers speeds from `0.25` to `4` in steps of
`0.25`. Normal speed (`1`) is the default.

```json
{"defaultPlaybackSpeed": 1}
```

### Default language

Sets the preferred audio language as a lowercase English name such as `"german"`. The default,
`"original"`, selects the video's original audio when the player can identify it. The player also
falls back to original audio when the preferred language is unavailable.

```json
{"defaultLanguage": "original"}
```

### Default subtitle language

Sets the preferred subtitle language independently of the audio language. Use a lowercase English
name such as `"german"`. When captions are enabled, a named preference selects a matching track if
available. The default, `"original"`, prefers captions in the video's original language and falls back
to an available track.

```json
{"defaultSubtitleLanguage": "original"}
```

### Subtitle settings

Controls the on-video caption styling and timing. Include `fontSize`, `color`, `backgroundColor`, and
`textShadow` when supplying a `subtitleSettings` object. The remaining fields are optional.

| Field | Value |
| --- | --- |
| `fontSize` | Caption size as a percentage of the video height. The player offers sizes `1` through `6`. |
| `color` | Text color in hex. |
| `backgroundColor` | Background color in hex, `rgb(...)`, or `rgba(...)`. The alpha in `rgba(...)` controls the rendered opacity. |
| `backgroundOpacity` | Opacity slider value from `0` to `1`. Match it to the background alpha when supplying both. |
| `textShadow` | `"none"` or a shadow with pixel offsets, pixel blur, and an `rgba(...)` color. |
| `fontFamily` | A CSS font family. Use `"var(--font)"` for the app font. |
| `alignment` | `"start"`, `"center"`, or `"end"`. |
| `offset` | Timing offset in seconds. Positive values delay subtitles. |

```json
{
  "subtitleSettings": {
    "fontSize": 3,
    "color": "#ffffff",
    "backgroundColor": "rgba(0, 0, 0, 0.8)",
    "backgroundOpacity": 0.8,
    "textShadow": "2px 2px 2px rgba(0,0,0,0.8)",
    "fontFamily": "var(--font)",
    "alignment": "center",
    "offset": 0
  }
}
```

### Captions enabled by default

Automatically turns captions on using the default subtitle language. Disabled by default.

```json
{"CCByDefault": true}
```

### Miniplayer enabled

Keeps playback in the miniplayer when you leave the watch page. Enabled by default.

```json
{"miniplayerEnabled": true}
```

### Preferred volume

Sets the initial player volume from `0` (muted) to `1` (full volume). The default is `0.5`.

```json
{"preferredVolume": 0.5}
```

---

## Content filters

Use `filterContentUrl` to point to a hosted [content filter list](./CONTENT-FILTERS.md). Once these
preferences are saved, `filterContentUrlAutoUpdate` set to `true` makes Materialious fetch the list on
startup.

```json
{
  "filterContentUrl": "https://example.com/materialious-filters.json",
  "filterContentUrlAutoUpdate": true
}
```

---

## Return YouTube Dislikes

Enables the Return YouTube Dislike integration. Disabled by default.

```json
{"returnYtDislikes": true}
```

### Return YouTube Dislikes instance

Specifies the API instance used for fetching dislike counts. For custom service URLs on Materialious
Full, see the [proxy configuration](./DOCKER-FULL.md#requests-to-invidiousryddearrow-are-blocked-at-the-proxy-level).

```json
{"returnYTDislikesInstance": "https://returnyoutubedislikeapi.com"}
```

---

## SponsorBlock

### SponsorBlock enabled

Enables SponsorBlock integration. It is on by default. Configure at least one category to fetch
segments.

```json
{"sponsorBlock": false}
```

### SponsorBlock instance

Specifies the SponsorBlock API instance.

```json
{"sponsorBlockUrl": "https://sponsor.ajay.app"}
```

### SponsorBlock categories

Maps each enabled category to a mode. Use `"automatic"` to skip the segment, `"manual"` to offer a Skip
button, or `"timeline"` to mark the segment on the timeline. Omit a category to disable it.

The categories in Settings are `sponsor`, `selfpromo`, `interaction`, `intro`, `outro`, `preview`, and `filler`.

```json
{
  "sponsorBlockCategoriesv2": {
    "sponsor": "manual",
    "selfpromo": "automatic",
    "preview": "timeline"
  }
}
```

### Display toast

Set `sponsorBlockDisplayToast` to `true` to hide the notification shown after skipping a segment. The
default is `false`, which shows the notification.

```json
{"sponsorBlockDisplayToast": true}
```

---

## DeArrow

Controls the DeArrow extension for removing sensational elements from YouTube titles and thumbnails.

### DeArrow enabled

Enables DeArrow. Disabled by default.

```json
{"deArrowEnabled": true}
```

### DeArrow instance

Specifies the DeArrow API instance.

```json
{"deArrowInstance": "https://sponsor.ajay.app"}
```

### DeArrow thumbnail instance

Specifies the DeArrow thumbnail instance.

```json
{"deArrowThumbnailInstance": "https://dearrow-thumb.ajay.app"}
```

### DeArrow titles only

Restricts DeArrow replacements to video titles. Enabled by default.

```json
{"deArrowTitlesOnly": true}
```

---

## Settings that require a Materialious backend

The settings loader registers these keys when it detects a Materialious backend, as in Materialious
Full. Their effects depend on the selected backend and client platform.

### Backend and subscriptions feed

| Key | Default | What it does |
| --- | --- | --- |
| `backendInUse` | `"ivg"` | Selects Invidious (`"ivg"`) or the experimental YouTube backend (`"yt"`). |
| `invidiousInstance` | Deployment's Invidious URL, if set | Sets the base URL of the Invidious instance. For the static image, use `VITE_DEFAULT_INVIDIOUS_INSTANCE`. |
| `engineFallbacks` | `[]` | Selects operations to handle with YouTube.js when using Invidious on supported clients. |
| `engineMaxConcurrentChannels` | `4` | Limits concurrent channel refreshes for the local subscriptions feed, from `1` to `4`. |
| `engineCooldownYT` | `6` | Sets how many hours to wait before refreshing a channel in the local subscriptions feed. |
| `engineCullYT` | `500` | Sets how many videos to retain in the local subscriptions feed. |

`engineFallbacks` takes an array containing any of `"Channel"`, `"ChannelContent"`, `"Comments"`,
`"ResolveUrl"`, `"Search"`, `"SearchSuggestions"`, `"Video"`, and `"Playlist"`.

```json
{"backendInUse": "ivg", "engineFallbacks": ["Search", "Video"]}
```

Use the sign-in flow to set the Invidious `authToken`. Environment defaults are sent to every client.

### Playback fallback

| Key | Default | What it does |
| --- | --- | --- |
| `youTubeJsFallback` | `true` | Lets supported clients use YouTube.js for playback when Invidious fails. |
| `youTubeJsAlways` | `false` | Uses YouTube.js first for video playback on supported clients. |
| `youTubeEmbedFallback` | `false` | Enables the embedded YouTube player as a playback fallback. |

### Android

| Key | Default | What it does |
| --- | --- | --- |
| `androidUseNativeShare` | `true` | Opens Android's share sheet for links when available. Set to `false` to copy the link to the clipboard. |
| `pauseOnNetworkChange` | `true` | Pauses playback when the network connection type changes. |
| `androidAutoFullscreen` | `false` | Enters fullscreen automatically when opening a video. |
| `androidRotateOnTilt` | `true` | Rotates fullscreen playback when the device is tilted. |
| `androidLockOrientation` | `true` | Locks fullscreen orientation to match the video's aspect ratio. |
| `androidAutoPip` | `true` | Enters picture-in-picture automatically when leaving the app during playback on supported devices. |

---

## Legacy settings

`showWarning` and `displayThumbnailAvatars` are legacy booleans retained in the settings registry.
The loader ignores `lowBandwidthMode`.
