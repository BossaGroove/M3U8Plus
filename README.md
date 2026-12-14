# M3U8 Plus [Download](#download)

M3U8 Plus is a desktop app (built with Electron) for downloading and playing
HLS video streams.

| Feature | Supported |
| :-- | --: |
| HLS video on demand | ✓ |
| HLS live streams (record while live) | ✓ |
| Custom HTTP headers | ✓ |
| AES-128 encrypted streams (standard HLS encryption) | ✓ |
| Custom decryption KEY and IV | ✓ |
| Local M3U8 files | ✓ |
| Batch downloads: a list or a CSV file, with a file name per video | ✓ |
| Default quality for multi-quality (master) playlists | ✓ |
| Download queue (choose how many downloads run at once) | ✓ |
| Adjustable connections per download (segments fetched in parallel) | ✓ |
| Pause and resume downloads, also after quitting the app | ✓ |
| Stalled segments retried automatically (adjustable timeout and retries) | ✓ |
| Light and dark themes | ✓ |
| Merge TS segments into MP4 | ✓ |
| HTTP proxy | ✓ |

Available in English, 繁體中文, 简体中文, 日本語 and Deutsch. It follows the system
language by default; change it in Settings. The interface uses Google's Noto Sans
in every language (bundled with the app), with the matching Japanese, Simplified
Chinese or Hong Kong Chinese variant for CJK text.

# How it works

---

<div align="center">
	<br>
	<img width="1024" src="resource/flowchart.png" alt="M3U8 Plus">
	<br>
</div>

---

# Finding a stream's M3U8 address

Open the video page in Chrome and press F12 to open DevTools. Switch to the
Network tab, type "m3u8" into the filter box, then press F5 to reload the page.
If the video is an HLS stream, its playlist shows up in the list: right-click it
and choose Copy → Copy link address. Paste that address into M3U8 Plus to
download the video and save it as an MP4 without re-encoding.

# Download

[Releases on GitHub](https://github.com/BossaGroove/M3U8Plus/releases)

# Building from source

### Requirements

Node.js 22.12 or later ([download](https://nodejs.org/)) and Yarn 1:

```
npm install -g yarn
```

### Get the code

```
git clone https://github.com/BossaGroove/M3U8Plus.git
cd M3U8Plus
```

### Install dependencies

```
yarn
```

This also downloads the FFmpeg binaries the app uses (static builds published by
[ffmpeg-static](https://github.com/eugeneware/ffmpeg-static), each checked
against its SHA-256) into `vendor/ffmpeg/<platform>-<arch>/`. On macOS both the
Apple Silicon and Intel builds are fetched, for packaging. To fetch them again:

```
yarn fetch-ffmpeg
```

### Run in development

```
yarn dev
```

Electron is downloaded the first time this runs.

### Type-check and build

```
yarn typecheck
yarn build
```

### Project layout

| Path | Contents |
| :-- | :-- |
| `src/main/` | Main process: windows, IPC, downloading, decryption, FFmpeg merging, local video playback |
| `src/preload/` | Preload script: exposes `window.api` to the sandboxed UI |
| `src/renderer/` | UI: Vue 3 + Element Plus (main window `index.html`, player `player.html`) |
| `src/shared/` | Types and the IPC contract shared by the main process and the UI |
| `src/locale/` | Translations: `en.json` (base language), `zh-HK.json`, `zh-CN.json`, `ja.json`, `de.json` |
| `src/renderer/src/fonts.css` | App font: bundled Noto Sans, CJK variant chosen by the UI language |
| `resource/icon/` | App icon: `AppIcon.icon` (Icon Composer source, compiled for macOS) and the files generated from it |
| `scripts/fetch-ffmpeg.mjs` | Downloads and verifies FFmpeg per platform |
| `scripts/build-icons.mjs` | Regenerates the icon files from `resource/icon/AppIcon.icon` (`yarn icons`, needs Xcode 26+) |
| `scripts/dev-bundle.mjs` | Gives the development Electron bundle the app's name and icon (run by `yarn dev`) |
| `scripts/check-locales.mjs` | Checks that every locale has the same messages and placeholders (part of `yarn typecheck`) |
| `electron.vite.config.ts` | electron-vite build configuration |

### Translations

All user-facing text lives in `src/locale/`. English (`en.json`) is the base
language and the fallback for anything missing. To change or add text, edit
`en.json` first, then the other files with the same keys; `yarn typecheck`
reports missing keys and mismatched `{placeholders}`. Messages use vue-i18n
syntax: `|` separates plural forms, so don't use `|` or `@` as plain text.

### Packaging (macOS)

```
yarn pack-mac
```

This creates two installers in `dist/`, each with the FFmpeg for its
architecture:

| File | For |
| :-- | :-- |
| `M3U8 Plus-mac_arm64-<version>.dmg` | Apple Silicon (M-series chips) |
| `M3U8 Plus-mac_x64-<version>.dmg` | Intel |

The installers aren't signed or notarized yet, so macOS Gatekeeper blocks them
when downloaded from the internet.

To publish to GitHub Releases (needs `GH_TOKEN`):

```
yarn release-mac
```

Windows packaging (`yarn pack-win`) isn't maintained or tested at the moment.

### Third-party licenses

- **FFmpeg** is a separate, GPL-licensed program. Its license text and build
  notes ship with the app (`Contents/Resources/ffmpeg.LICENSE` and
  `ffmpeg.README`).
- **Noto Sans** fonts (Latin, JP, SC, HK; via [Fontsource](https://fontsource.org))
  are licensed under the SIL Open Font License 1.1. The license texts ship with
  the app (`Contents/Resources/licenses/`).
