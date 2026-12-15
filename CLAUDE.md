# CLAUDE.md

Guidance for AI-assisted development in this repository.

## What this is

**M3U8 Plus** is a desktop app (Electron, macOS first) for downloading HLS
(M3U8) video: on-demand and live streams, AES-128 decryption, custom headers,
local playlists, and merging segments into MP4 with ffmpeg. See
[README.md](README.md) for features and build instructions.

## Hard rules

- **No tracking.** No analytics, telemetry or other third-party network calls.
  The app contacts the stream URLs the user enters and, for Software Update
  (`src/main/updater.ts`, electron-updater), this repo's GitHub Releases, which
  the user can turn off; both go through the proxy they configure. An update
  check sends nothing about the user.
- **The UI stays sandboxed.** Windows run with `sandbox: true`,
  `contextIsolation: true` and no `nodeIntegration`. A new capability gets a
  typed channel in `src/shared/ipc.ts` (including the runtime allowlist), a
  handler in `src/main/ipc.ts`, and argument checks there. Never loosen
  `webPreferences` or the Content-Security-Policy to make something work.
- **TypeScript stays on 6.0.x.** vue-tsc needs the compiler API that
  TypeScript 7 no longer ships.
- **ffmpeg comes from `scripts/fetch-ffmpeg.mjs`** (SHA-256 pinned, into the
  gitignored `vendor/ffmpeg/`). Never commit binaries; keep `ffmpeg.LICENSE`
  and `ffmpeg.README` bundled with each build.
- **Fonts are bundled, never fetched.** The UI uses Noto Sans from
  `@fontsource-variable/*`, set up in `src/renderer/src/fonts.css`; use
  `var(--app-font)` rather than naming font families (monospace excepted). Keep
  the OFL license files shipped (`extraResources` → `Resources/licenses/`).

## Build & test

```bash
yarn              # install; postinstall fetches ffmpeg
yarn dev          # dev build with hot reload for the UI
yarn typecheck    # tsc (main/preload/shared) + vue-tsc (renderer)
yarn build        # typecheck + electron-vite build -> out/
yarn pack-mac     # the universal DMG in dist/ (never publishes)
yarn icons        # regenerate icon files from resource/icon/AppIcon.icon (Xcode 26+)
```

Electron downloads its binary on first use; after any `yarn add` / `yarn
remove`, `yarn dev` fetches it again (or run
`node node_modules/electron/install.js`).

## Conventions

- Electron 45, macOS 13+, one universal app (Apple Silicon + Intel; ffmpeg
  joined with lipo by `scripts/fetch-ffmpeg.mjs`). electron-vite: ESM main process, CommonJS preload
  (required for sandboxed preloads), Vue 3 + Element Plus renderer. Strict
  TypeScript with `verbatimModuleSyntax` (use `import type`).
- **No hard-coded user-facing text.** Every string the user sees (UI,
  dialogs, task statuses) lives in `src/locale/*.json`; English (`en.json`) is
  the base language. The main process sends keys + parameters, never display
  text. In components use `useT()` from `src/renderer/src/i18n.ts` (keys are
  type-checked); in the main process use `t()` from `src/main/i18n.ts`. Add a
  key to all five locale files; `yarn typecheck` runs `scripts/check-locales.mjs`.
  Don't use `|` or `@` as plain text in messages (vue-i18n syntax).
- Indent with tabs (one tab per level), JSON included; Markdown and YAML use
  spaces (`.editorconfig`).
- Commit style: short imperative subject; group by feature.
- `TODO(bug)` comments and IDs like "D1" refer to the defect list in the
  maintainers' private working docs (see below); treat them as stable
  identifiers.

## Private working docs

If an `internal/` directory exists in this checkout (a separate private
repository, gitignored here), read `internal/CLAUDE.md` before starting
work. It carries the full project context.
