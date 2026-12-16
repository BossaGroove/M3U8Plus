# Changelog

All notable changes to M3U8 Plus are recorded here. Each release's entry is shown in the app (Settings → Software Update) and on its GitHub release.

Version headings are `## <version> — <date>`; the release workflow reads the version from the heading, so it must match the tag. Keep each entry on one line: GitHub shows line breaks in release notes as they are.

## 1.0.0 — 2026-12-16

Initial release.

### Added

- **Downloads:** on-demand and live HLS streams, merged into MP4 with the bundled FFmpeg (no re-encoding).
- **Stream support:** AES-128 encryption, quality selection for master playlists (Settings → Default Quality), fMP4/CMAF segments, byte-range playlists, separate audio tracks.
- **Resumable downloads:** stop, start and retry, also after the app restarts; edit a stopped download to replace an expired link.
- **Download list:** multiple selection for Start, Stop, Retry and Delete; a details panel with segments, size, quality and request.
- **Context menu:** start, stop, retry, edit, delete, open folder, copy link; play or show in Finder when finished.
- **Batch downloads:** from a list or a CSV file; local M3U8 files; Merge Segments for existing TS files.
- **Error handling:** per-segment timeout and retries; HTTP 429 responses slow the download down instead of failing it.
- **Software Update:** checks this repository's GitHub Releases at launch and daily; optional automatic install and beta versions.
- **Appearance:** light and dark themes; English, 繁體中文, 简体中文, 日本語 and Deutsch.
- **Privacy:** no analytics or telemetry; the update check is the only network access besides your streams and can be turned off.
