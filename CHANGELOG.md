# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.0.0] - 2026-12-14

### Fixed

- Polling no longer multiplies on failure: one retry timer with backoff
  (15s → 30s → 60s → 120s up to the refresh interval). 401, 403 and 409 wait for the
  next scheduled poll instead of retrying every 15 seconds.
- The usage request is bounded: a 10-second timeout on the Host answers 504 and the
  client aborts on teardown, so a stalled upstream no longer leaves permanent requests.
- The row configuration is read by its Loader entry id, so `refreshSeconds` and
  `apiKeyEnv` from Configure reach the widget and the panel.
- Concurrent polls share one upstream request and a short cache, so the widget and the
  sidebar panel no longer double the calls to OpenCode.
- The refresh interval is capped at one day and clamped in the client, so a large value
  can no longer turn the timer into a busy loop.

### Changed

- The sidebar panel shows the configured endpoint and credential name, or an em dash
  until the form loads, instead of hard-coded defaults.
- The plugin stylesheet is created and disposed with the plugin, and a reinstall with
  edited CSS applies without a hard page reload.
- The limits card is reachable from the keyboard; Escape returns focus to the pill, and
  `aria-expanded` is only set when a card is shown.
- Meter statuses and reset units come from the locale dictionary instead of raw English.

### Removed

- **Breaking:** the `apiKey` row-config field. Store the key in the DSH credential store
  under the name given by `apiKeyEnv` (default `OPENCODE_GO_API_KEY`).

### Migration

1. If the profile's `cordis.patch.yml` has `apiKey` under the `opencode-go-limits` row,
   delete that line.
2. Store the key in the credential store under the configured name, or point
   `apiKeyEnv` at an existing credential.
3. Restart or let the profile recompose; the route answers 409 until the credential
   resolves, 200 afterwards.
