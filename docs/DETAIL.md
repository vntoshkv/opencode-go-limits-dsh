# OpenCode Go limits

Shows how much of your OpenCode Go subscription limits you have used: the 5-hour, weekly, and monthly meters.

## Where it appears

A compact line in the composer dock:

```
>_   5h: 3%   7d: 1%   30d: 0%
```

- **Click** the pill to open a card with a bar per window, its percentage, the limit status, and when it resets.
- **Click** the card, or press Enter on it, to open the full panel in the right sidebar; Escape closes the card and returns focus to the pill.
- The panel is also available from the sidebar's add-tab menu as "OpenCode Go limits".

## The panel

The sidebar panel shows a monthly usage chart, one row per window with a bar, status, exact reset time, when the data was last updated, the refresh interval, the endpoint, and the credential name it reads. **Refresh** re-requests both the meters and the chart immediately.

## Monthly chart

The chart mirrors the OpenCode Console's Go usage graph:

- green line — cumulative percentage of the monthly allowance by UTC day;
- gold line — forecast to the next renewal at the average pace since the period started (`used / elapsed days`);
- dashed line at 100% — the monthly limit;
- header — used percent, renewal date, projected percent at current pace;
- footer — average percent per day and the selected plan.

Data comes from `GET /console/api/v2/usage/export?range=90d&user_id=<owner>` (daily `cost_usd` per model, provider `opencode-go`), `GET /inference/go/v1/models` (`go.monthly_usage[plan]`) and `GET /console/api/v2/me` (the key owner). Filtering the export by the owner keeps a per-member Go Teams meter accurate; other members' rows are not requested. A day's usage is `sum(cost_usd / monthly_usage * 100)`.

In **Configure**, **Plan** defaults to `auto`: a plan is selected only when exactly one plan's export total rounds to the live monthly percent. With several candidates early in the period it stays on `go`, so Go Plus and Go Teams users should pin the plan in Configure. The Host route `/plugins/opencode-go-limits/history` caches the result for 10 minutes.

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

- 401 means the key is invalid; 403 means the workspace has no active Go subscription or the key lacks the `usage:read` scope (needed for the export); 409 means no credential was found under the configured name.
- The plugin only reads the credential name you configure; it does not scan other plugins' settings or the credentials file.
- The chart uses the `opencode-go` provider rows and UTC days; it is daily, not intraday. The forecast is linear at the average pace since the period start, like the Console graph.
- A renewal can happen mid-day, while export rows cover whole UTC days. Usage from before renewal on that date cannot be split out of the CSV, so the Host anchors the series and the forecast to the live monthly meter: any surplus is removed from the earliest days, and a shortfall from rounding or export lag is added to the latest day. The boundary day is therefore approximate, but the total and pace match the live meter.
