# OpenCode Go limits

Shows how much of your OpenCode Go subscription limits you have used: the 5-hour, weekly, and monthly meters.

## Where it appears

A compact line in the composer dock:

```
>_   5h: 3%   7d: 1%   30d: 0%
```

- **Hover** previews a card with a bar per window, its percentage, the limit status, and when it resets.
- **Click** opens that card as a dialog, the same way the composer's token and cache pills open theirs. Clicking anywhere in the dialog opens the full panel in the right sidebar.
- The panel is also available from the sidebar's add-tab menu as "OpenCode Go limits".

## The panel

The sidebar panel shows one row per window with a bar, status, exact reset time, when the data was last updated, the refresh interval, the endpoint, and the credential name it reads. **Refresh** re-requests immediately.

## Setup

Nothing to enter in the common case: the plugin resolves the API key from the DSH credential that the `opencode-go` model provider uses, `OPENCODE_GO_API_KEY`.

If your key lives under a different name, keep it in the DSH credential store under that name and open **Plugins → OpenCode Go limits → Configure** to set **API key credential** to it.

Never put a key into the plugin configuration itself: the row config is written to the profile patch as plain text, so secrets belong in the credential store.

If an earlier version stored a key in the row config, delete that `apiKey` line from the profile's `cordis.patch.yml` and rotate the key; this release no longer reads the field.

The Host half calls `https://opencode.ai/inference/go/v1/usage` with `Authorization: Bearer <key>` and serves the result to the browser over `/plugins/opencode-go-limits/usage`. The key never reaches the browser.

Response shape, per the [OpenCode docs](https://opencode.ai/docs/console/go/#usage):

```json
{ "usage": {
  "rolling": { "status": "ok", "percent": 30, "resetsAt": "2026-11-21T15:00:00.000Z" },
  "weekly":  { "status": "rate-limited", "percent": 100, "resetsAt": "2026-11-23T00:00:00.000Z" },
  "monthly": { "status": "ok", "percent": 50, "resetsAt": "2026-12-01T00:00:00.000Z" } } }
```

## Limitations

- 401 means the key is invalid; 403 means the workspace has no active Go subscription; 409 means no credential was found under the configured name.
- The plugin only reads the credential name you configure; it does not scan other plugins' settings or the credentials file.
- The OpenCode API reports percentages, not dollar amounts, so the meters show percentages only.
