# opencode-go-limits-dsh

A DSH plugin that shows how much of your OpenCode Go subscription you have used:
the 5-hour, weekly, and monthly limits.

## What it does

- A pill in the composer dock, styled like the built-in token and cache-hit pills:
  `>_ 5h 3% · 7d 1% · 30d 0%`.
- Clicking the pill opens a card with a bar per window, its percentage, the
  limit status, and when it resets.
- The card's button (or Enter on it) opens the full panel in the right sidebar:
  exact reset times, last refresh, refresh interval, the endpoint, the credential
  name, and a Refresh button. Escape closes the card and returns focus to the pill.

## Requirements

- DeepSeek Harness with the Web GUI.
- An OpenCode Go subscription and its API key. The usage endpoint is
  `https://opencode.ai/inference/go/v1/usage`
  ([docs](https://opencode.ai/docs/console/go/#usage)).

## Install

1. Copy this directory anywhere on the machine.
2. In DSH open **Plugins → Add plugin** and pick the directory (or install it from
   the command line through the plugin manager).
3. The plugin appears as **OpenCode Go limits**.

## Configure the key

The key never lives in this repository or in the plugin configuration. The Host half
resolves it from a DSH credential, by default `OPENCODE_GO_API_KEY` — the same name the
`opencode-go` model provider uses, so an existing setup needs no extra step.

If your key is stored under another name, keep it in the DSH credential store under
that name and point the row at it: **Plugins → OpenCode Go limits → Configure**, then
set **API key credential** to that name.

A row config is persisted in the profile patch as plain text, so a key pasted into the
configuration would land on disk and in profile backups. Secrets belong in the
credential store.

If an earlier version stored a key in the row config, delete that `apiKey` line from
the profile's `cordis.patch.yml` and rotate the key: this release no longer reads the
field, but it stays in the file — and in its backups — until you remove it.

The key is read on the Host and never sent to the browser. Usage data reaches the
widget through `/plugins/opencode-go-limits/usage` on the DSH host.

## Layout

| File | Role |
| --- | --- |
| `index.js` | Host half: `Config` schema, credential resolution, usage route |
| `client.js` | Client half: pill, card, sidebar panel |
| `cordis.patch.yml` | Bundle row and its default config |
| `locale/*.json` | English and Russian metadata |
| `docs/DETAIL.md` | Plugin detail page |
| `icon.svg` | Original icon (not the OpenCode trademark) |

## Notes

- The OpenCode API reports percentages, not dollar amounts.
- 401 means the key is invalid, 403 means the workspace has no active Go
  subscription, 409 means no credential was found under the configured name.
- The Host half resolves `@deepseek-ai/schemastery`, `@deepseek-ai/dsh-credentials` and
  `@deepseek-ai/cosmokit` from the running DSH installation, so the bundle declares no
  dependencies.
