<div align="center">  <img src="./branding/MaterialiousAppIcon.svg" width="200px" />
  <h1>Materialious</h1>
  <quote>
    Modern Material design for YouTube and Invidious.
  </quote>
</div>

&nbsp;

<p align="center">
  <a href="./LICENSE"><img alt="License: AGPL-3.0" src="https://img.shields.io/github/license/Materialious/Materialious?color=33a34e" /></a>
  <a href="https://github.com/Materialious/Materialious/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/Materialious/Materialious" /></a>
  <a href="https://github.com/Materialious/Materialious/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/Materialious/Materialious/total" /></a>
  <a href="https://github.com/Materialious/Materialious/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/Materialious/Materialious?logo=github" /></a>
  <a href="https://f-droid.org/packages/us.materialio.app/"><img alt="F-Droid" src="https://img.shields.io/f-droid/v/us.materialio.app?logo=f-droid" /></a>
  <a href="https://matrix.to/#/#ward:matrix.org"><img alt="Matrix" src="https://img.shields.io/badge/matrix-%23ward%3Amatrix.org-0dbd8b?logo=matrix" /></a>
</p>

&nbsp;

---

![Preview of homepage](./previews/home-preview.png)

## Table of Contents

- [Features](#features)
- [Docker deployment](#docker-deployment)
- [Legacy Docker deployment, Invidious only](#legacy-docker-deployment-invidious-only)
- [Installing as a app](#installing-as-a-app)
- [Translations](#translations)
- [Previews](#previews)
- [Have any questions?](#have-any-questions)
- [Special thanks to](#special-thanks-to)
- [Contributing](#contributing)
- [License](#license)

# Features

- **Accounts & Syncing**
  - No account needed: history, subscriptions & playlists are stored on your device.
  - Copy your data between devices with a QR code.
  - Internal account system (optional).
    - Subscriptions are end-to-end encrypted.
    - History & watch progress syncing.
    - [Proof-of-work Captcha](https://github.com/altcha-org/altcha).
  - Subscription importing/exporting, with automatic Invidious/Materialious import & export.
  - Sync your watch progress between Invidious sessions.
- **Invidious & Subscriptions**
  - Invidious is optional.
    - Enjoy Materialious without an Invidious instance via our YouTube backend.
    - Local video fallback if Invidious fails loading videos.
  - Invidious companion support.
  - Integrates with Invidious subscriptions.
- **Integrations**
  - SponsorBlock built-in.
  - [Return YouTube Dislike](https://github.com/Anarios/return-youtube-dislike) (RYD) built-in.
  - [DeArrow](https://github.com/ajayyy/DeArrow) built-in.
- **Player**
  - Chapters.
  - Mini player (PIP).
  - Playlists.
- **Platform & Privacy**
  - Android TV support.
  - Support for disabling certificate validation for homelab users.
  - No ads.
  - No tracking.
  - Light/Dark themes.
  - Custom colour themes.
  - PWA support.
  - YT path redirects.

# Docker deployment

This version of Materialious is feature rich, has its own account system (optional) & is easier to setup.

Quick deployment:

```bash
curl -fsSL https://raw.githubusercontent.com/Materialious/Materialious/main/deploy-full.sh | bash
```

[Please read the guide here](./docs/DOCKER-FULL.md)

# Legacy Docker deployment, Invidious only.

This version of Materialious is still **fully** supported, but is purely just a Invidious frontend without any fancy bells and whistles, this version is harder to deploy...

[Please read the guide here](./docs/DOCKER.md)

# Installing as a app

## Desktop

| Platform                 | x64                         | ARM64                         |
| ------------------------ | --------------------------- | ----------------------------- |
| **Windows**              | [Installer (.exe)][win-x64] | [Installer (.exe)][win-arm64] |
| **macOS**                | [Universal (.dmg)][mac]     | [Universal (.dmg)][mac]       |
| **Debian / Ubuntu**      | [.deb][deb-x64]             | [.deb][deb-arm64]             |
| **Fedora / openSUSE**    | [.rpm][rpm-x64]             | [.rpm][rpm-arm64]             |
| **Any Linux (AppImage)** | [.AppImage][appimage-x64]   | [.AppImage][appimage-arm64]   |
| **Any Linux (zip)**      | [.zip][zip-x64]             | [.zip][zip-arm64]             |

### Flatpak

<a href="https://flathub.org/apps/us.materialio.Materialious"><img height="56" alt="Get it on Flathub" src="https://flathub.org/assets/badges/flathub-badge-en.png" /></a>

```bash
flatpak install flathub us.materialio.Materialious
```

### Installing a downloaded Linux package

Run the command for your distribution from the folder you downloaded the package to:

| Distribution        | Command                                       |
| ------------------- | --------------------------------------------- |
| **Debian / Ubuntu** | `sudo apt install ./Materialious-linux-*.deb` |
| **Fedora**          | `sudo dnf install ./Materialious-linux-*.rpm` |
| **openSUSE**        | `sudo zypper in ./Materialious-linux-*.rpm`   |

## Android

<table>
  <tr>
    <td align="center"><a href="https://f-droid.org/packages/us.materialio.app/"><img height="80" alt="Get it on F-Droid" src="https://fdroid.gitlab.io/artwork/badge/get-it-on.png" /></a></td>
    <td align="center"><a href="https://apt.izzysoft.de/fdroid/index/apk/us.materialio.app"><img height="80" alt="Get it on IzzyOnDroid" src="https://codeberg.org/IzzyOnDroid/repo/raw/commit/9873f08e282332a231e64d9729f810f427a521e4/assets/IzzyOnDroid.png" /></a></td>
  </tr>
  <tr>
    <td align="center"><a href="https://github.com/Materialious/Materialious/releases/latest/download/app-universal-release-signed.apk"><img height="80" alt="Get it on GitHub" src="https://raw.githubusercontent.com/NeoApplications/Neo-Backup/034b226cea5c1b30eb4f6a6f313e4dadcbb0ece4/badge_github.png" /></a></td>
    <td align="center"><a href="http://apps.obtainium.imranr.dev/redirect.html?r=obtainium://add/https://github.com/Materialious/Materialious"><img height="54" alt="Get it on Obtainium" src="https://raw.githubusercontent.com/ImranR98/Obtainium/e3fcf6e0b5187445a76462b4042aba6b2fc15047/assets/graphics/badge_obtainium.png" /></a></td>
  </tr>
</table>

## Android TV

[Download the Android TV APK][android-tv]

The TV edition checks GitHub for updates and asks before installing them. Android may ask you to allow installs from Materialious. It installs separately from the regular Android app.

[win-x64]: https://github.com/Materialious/Materialious/releases/latest/download/Materialious-win32-x64.exe
[win-arm64]: https://github.com/Materialious/Materialious/releases/latest/download/Materialious-win32-arm64.exe
[mac]: https://github.com/Materialious/Materialious/releases/latest/download/Materialious-darwin-universal.dmg
[deb-x64]: https://github.com/Materialious/Materialious/releases/latest/download/Materialious-linux-amd64.deb
[deb-arm64]: https://github.com/Materialious/Materialious/releases/latest/download/Materialious-linux-arm64.deb
[rpm-x64]: https://github.com/Materialious/Materialious/releases/latest/download/Materialious-linux-x86_64.rpm
[rpm-arm64]: https://github.com/Materialious/Materialious/releases/latest/download/Materialious-linux-aarch64.rpm
[appimage-x64]: https://github.com/Materialious/Materialious/releases/latest/download/Materialious-linux-x86_64.AppImage
[appimage-arm64]: https://github.com/Materialious/Materialious/releases/latest/download/Materialious-linux-arm64.AppImage
[zip-x64]: https://github.com/Materialious/Materialious/releases/latest/download/Materialious-linux-x64.zip
[zip-arm64]: https://github.com/Materialious/Materialious/releases/latest/download/Materialious-linux-arm64.zip
[android-tv]: https://github.com/Materialious/Materialious/releases/latest/download/app-universal-release-tv-signed.apk

# Translations

Help [translate Materialious via Weblate](https://toolate.othing.xyz/projects/materialious/)!

<a href="https://toolate.othing.xyz/projects/materialious/">
<img src="https://toolate.othing.xyz/widget/materialious/materialious/multi-auto.svg" alt="Translation status" />
</a>

# Previews

<details>
<summary><b>More screenshots</b></summary>

## Mobile

<p align="center"><img src="./previews/mobile-preview.png" width="260" alt="Preview of the mobile app" /></p>

## Android TV Home

<p align="center"><img src="./previews/android-tv-home.png" width="640" alt="Preview of subscriptions page on Android TV" /></p>

## Android TV Player

<p align="center"><img src="./previews/android-tv-player.png" width="640" alt="Preview of player on Android TV" /></p>

## Login

<p align="center"><img src="./previews/login-previews.png" width="640" alt="Preview of Login page" /></p>

## Player

<p align="center"><img src="./previews/player-preview.png" width="640" alt="Preview of player" /></p>

## Settings

<p align="center"><img src="./previews/setting-preview.png" width="640" alt="Preview of settings" /></p>

## Channel

<p align="center"><img src="./previews/channel-preview.png" width="640" alt="Preview of channel" /></p>

## Chapters

<p align="center"><img src="./previews/chapter-previews.png" width="640" alt="Preview of chapters" /></p>

## Playlists

<p align="center"><img src="./previews/playlist-preview.png" width="640" alt="Preview of playlist page" /></p>
<p align="center"><img src="./previews/playlist-preview-2.png" width="640" alt="Preview of playlist on video page" /></p>

</details>

# Have any questions?

[Join our Matrix space](https://matrix.to/#/#ward:matrix.org)

# Special thanks to

- [SecularSteve](https://github.com/SecularSteve) for creating Materialious' logo.
- [Invidious](https://github.com/iv-org).
- [Clipious](https://github.com/lamarios/clipious) for inspiration & references to undocumented Invidious routes.
- [Beer CSS](https://github.com/beercss/beercss) (Especially the [YouTube template](https://github.com/beercss/beercss/tree/main/src/youtube) what was used as the base for Materialious.)
- [LuanRT](https://github.com/LuanRT) for YouTube.js & SABR implementation.
- [FreeTube](https://github.com/FreeTubeApp/FreeTube) for their subtitle fix.
- [spotube](https://github.com/KRTirtho/spotube) for using their README layout for local installation.
- Every dependency in [package.json](/materialious/package.json).

# Contributing

Contributions are welcome! Please read the guidelines below before getting started.

- [How Materialious is built](./docs/BUILDING.md)
- [How to contribute to Materialious](./docs/DEV.md)
- [Code of Conduct](./CODE_OF_CONDUCT.md)

# License

[Materialious](LICENSE) is licensed under the [GNU Affero General Public License v3.0](https://www.gnu.org/licenses/agpl-3.0.en.html) (AGPL-3.0).
