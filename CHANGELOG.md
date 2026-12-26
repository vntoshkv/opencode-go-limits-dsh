# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.1.0] - 2026-12-26

### Added

- Monthly usage chart in the sidebar panel, modelled on the OpenCode Console Go
  graph: cumulative percent by UTC day, forecast to renewal at the average pace,
  100% limit line, renewal date, average percent per day, and plan label.
- Host route `/plugins/opencode-go-limits/history` builds the series from the
  Console Usage Export API (`range=90d`) and the public Go model catalog
  (`go.monthly_usage[plan]`), scoped with `user_id` to the key owner from
  `/console/api/v2/me` so Go Teams shows only that member's allowance. It anchors
  the history and forecast to the live monthly percent (correcting whole-UTC-day
  boundary attribution), caches for 10 minutes, and bypasses the cache on Refresh.
  The new volatile `plan` setting (`auto` by default) selects a plan only when a
  single candidate matches the rounded live percent; otherwise it falls back to
  `go`, and Go Plus / Go Teams can pin the plan in Configure.

## [2.0.0] - 2026-12-14

### Fixed

- Polling no longer multiplies on failure. One timer schedules the next poll only
  after the current one settles, and every failure backs off 15s → 30s → 60s → 120s
  up to the configured refresh interval, so a credential saved while the widget shows
  an error recovers quickly while a persistent failure stops the old 15-second
  hammering.
- The usage request is bounded. The Host gives the upstream call a 10-second timeout
  and answers 504 when it expires; the client aborts on teardown and reports a
  localized "timeout" instead of the browser's abort text.
- The row fields are declared live (volatile), so the Configure form exists at all,
  and the Host reads them per request: an edit applies without reloading the plugin.
  The client reads the same form by its Loader entry id, so `refreshSeconds` and
  `apiKeyEnv` from Configure reach the widget and the panel for the first time.
- Concurrent polls share one upstream request, and a successful payload is cached for
  `min(30, refreshSeconds / 3)` seconds. The cache and any pending request are keyed by
  the credential and endpoint that produced them, so a rotated key is never answered
  from the old data, and a manual Refresh (`?force=1`) bypasses the cache.
- The client clamps the poll interval to 30s–24h, so a value above the timer limit can
  no longer turn "refresh rarely" into a busy loop. A saved value above the clamp keeps
  activating instead of failing schema validation.

### Changed

- The sidebar panel shows the configured endpoint and credential name, or an em dash
  until the form loads, instead of hard-coded defaults.
- The plugin stylesheet is created and disposed with the plugin, and a reinstall with
  edited CSS applies without a hard page reload.
- The limits card stays a labelled dialog with its meters readable to assistive
  technology and gains an "open the panel" button. Focus moves to that button when the
  card opens, Escape closes the card and returns focus to the pill, and
  `aria-expanded` is true only while a card is shown.
- Meter statuses and reset units come from the locale dictionary instead of raw
  English, and an unparsable reset timestamp is skipped instead of rendering
  "Invalid Date".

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
