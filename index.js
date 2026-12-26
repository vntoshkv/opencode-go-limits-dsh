import { createRequire } from 'node:module'
import path from 'node:path'

/**
 * Host half of the OpenCode Go limits plugin.
 *
 * The key is never sent to the browser: this half resolves it from the DSH
 * credential store (`apiKeyEnv` names the credential, by default the same
 * `OPENCODE_GO_API_KEY` the OpenCode Go model provider uses), calls the usage
 * endpoint, and serves the JSON to the Client through its own web route.
 *
 * Endpoint documented at https://opencode.ai/docs/console/go/#usage
 *
 * A workspace-linked bundle has no dependency on the shipped packages, so the
 * shipped modules are resolved from the running DSH installation.
 */
function resolveFromInstall(spec) {
  const anchors = []
  if (process.env.DSH_INSTALL_DIR) anchors.push(process.env.DSH_INSTALL_DIR)
  if (process.resourcesPath) {
    anchors.push(path.join(process.resourcesPath, 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh'))
    anchors.push(path.join(process.resourcesPath, 'app', 'dsh', 'node_modules', '@deepseek-ai', 'dsh'))
    anchors.push(path.join(process.resourcesPath, 'dsh', 'node_modules', '@deepseek-ai', 'dsh'))
  }
  const execDir = path.dirname(process.execPath)
  anchors.push(path.join(execDir, '..', 'Resources', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh'))
  anchors.push(path.join(execDir, '..', 'Resources', 'app', 'dsh', 'node_modules', '@deepseek-ai', 'dsh'))

  for (const anchor of anchors) {
    try {
      return createRequire(path.join(anchor, 'package.json'))(spec)
    } catch (error) {
      if (error && error.code === 'MODULE_NOT_FOUND') continue
      throw error
    }
  }
  throw new Error(`cannot resolve ${spec} from the DSH installation`)
}

const schemastery = resolveFromInstall('@deepseek-ai/schemastery')
const z = schemastery.default ?? schemastery
const credentialsModule = resolveFromInstall('@deepseek-ai/dsh-credentials')
const credentialRef = credentialsModule.credentialRef || ((name) => name)
const cosmokit = resolveFromInstall('@deepseek-ai/cosmokit')
const isVolatile = cosmokit.isVolatile
  || ((value) => value !== null && typeof value === 'object' && typeof value.get === 'function')

/** Settings exposes editable fields as live references; read the current value. */
function readValue(value) {
  return isVolatile(value) ? value.get() : value
}

const DEFAULT_ENDPOINT = 'https://opencode.ai/inference/go/v1/usage'
const DEFAULT_CREDENTIAL = 'OPENCODE_GO_API_KEY'
const ROUTE_PATH = '/plugins/opencode-go-limits/usage'
const HISTORY_ROUTE_PATH = '/plugins/opencode-go-limits/history'
const MODELS_ENDPOINT = 'https://opencode.ai/inference/go/v1/models'
const EXPORT_ENDPOINT = 'https://opencode.ai/console/api/v2/usage/export?range=90d'
const ME_ENDPOINT = 'https://opencode.ai/console/api/v2/me'
const REQUEST_TIMEOUT_MS = 10000
const EXPORT_TIMEOUT_MS = 20000
const CACHE_TTL_MS = 30000
const MIN_CACHE_TTL_MS = 5000
const HISTORY_CACHE_TTL_MS = 10 * 60 * 1000
const DAY_MS = 86400000
const PLAN_ROUNDING_TOLERANCE = 0.5

export const inject = ['webServer', 'credentials']

export const Config = z.object({
  // Volatile fields are the only ones a settings form can expose; the handler reads
  // them through readValue() so an edit applies without reloading the plugin.
  endpoint: z.string().volatile().description('Usage endpoint').default(DEFAULT_ENDPOINT),
  apiKeyEnv: z.string().volatile().role('credential-ref').description('API key credential').default(DEFAULT_CREDENTIAL),
  refreshSeconds: z.number().volatile().description('Refresh interval in seconds').step(1).min(30).default(300),
  plan: z.union(['auto', 'go', 'go-plus', 'go-teams']).volatile().description('Go plan for the monthly chart').default('auto'),
})

async function resolveApiKey(ctx, config) {
  const raw = readValue(config.apiKeyEnv)
  const name = typeof raw === 'string' ? raw.trim() : ''
  if (name === '') return undefined
  const hit = await ctx.credentials.resolve(credentialRef(name))
  return hit && typeof hit.value === 'string' && hit.value !== '' ? hit.value : undefined
}

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(payload))
}

/** Cache a successful payload briefly, never longer than a third of the poll interval. */
function cacheTtlMs(config) {
  const seconds = Number(readValue(config && config.refreshSeconds))
  const thirdInterval = Number.isFinite(seconds) && seconds > 0 ? (seconds * 1000) / 3 : CACHE_TTL_MS
  return Math.max(MIN_CACHE_TTL_MS, Math.min(CACHE_TTL_MS, thirdInterval))
}

/** One upstream request with its own deadline; never throws. */
async function fetchUpstream(url, apiKey, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController()
  let timedOut = false
  const timeout = setTimeout(() => { timedOut = true; controller.abort() }, timeoutMs)
  try {
    const headers = {}
    if (typeof apiKey === 'string' && apiKey !== '') headers.Authorization = `Bearer ${apiKey}`
    const upstream = await fetch(url, { headers, signal: controller.signal })
    return {
      status: upstream.status,
      body: await upstream.text(),
      contentType: upstream.headers.get('content-type') || 'application/json; charset=utf-8',
    }
  } catch (error) {
    return {
      status: timedOut ? 504 : 502,
      body: JSON.stringify({
        error: timedOut ? 'upstream request timed out' : `upstream request failed: ${(error && error.message) || error}`,
      }),
      contentType: 'application/json; charset=utf-8',
    }
  } finally {
    clearTimeout(timeout)
  }
}

/** Minimal CSV reader: quoted fields, doubled quotes, CRLF. */
function parseCsv(text) {
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 1 } else quoted = false
      } else field += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') { row.push(field); field = '' }
    else if (ch === '\n') { row.push(field.replace(/\r$/, '')); rows.push(row); row = []; field = '' }
    else field += ch
  }
  if (field !== '' || row.length > 0) { row.push(field.replace(/\r$/, '')); rows.push(row) }
  return rows.filter(r => r.some(cell => cell !== ''))
}

function utcDayKey(date) {
  return date.toISOString().slice(0, 10)
}

function nextUtcDayKey(key) {
  const date = new Date(`${key}T00:00:00.000Z`)
  date.setUTCDate(date.getUTCDate() + 1)
  return utcDayKey(date)
}

/** Length of one month before `date`, clamped to the target month's last day. */
function previousUtcMonth(date) {
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 1, 1,
    date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds(), date.getUTCMilliseconds()))
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(date.getUTCDate(), lastDay))
  return target
}

function round(value, digits = 2) {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function upstreamFailure(label, result) {
  let detail = ''
  try {
    const parsed = JSON.parse(result.body)
    detail = (parsed && parsed.error && (parsed.error.message || parsed.error.code)) || parsed.error || parsed.message || ''
  } catch (error) {
    detail = String(result.body || '').slice(0, 180)
  }
  if (detail && typeof detail === 'object') detail = JSON.stringify(detail)
  const status = result.status >= 400 && result.status < 600 ? result.status : 502
  return { status, payload: { error: `${label}: ${detail || `HTTP ${result.status}`}` } }
}

/**
 * Build the OpenCode Console's monthly chart data.
 *
 * `range=90d` export is per UTC day and model in `cost_usd`, filtered with
 * `user_id` to the member or service account that owns the API key; a Go Teams
 * meter belongs to one member, so workspace totals would misreport it. Each
 * model's `go.monthly_usage[plan]` is the dollar allowance that counts as 100%
 * of that model's share, so a day's usage is `sum(cost_usd / limit * 100)`.
 *
 * The export only has whole UTC days while a renewal may happen mid-day. The
 * live monthly meter is authoritative for "used now": the history is adjusted
 * to end at it, taking any surplus (pre-renewal usage on the boundary day) off
 * the first days, and the forecast is calculated from the live value.
 *
 * When the plan is `auto`, a plan is chosen only if its export total is the
 * only one that rounds to the live whole-number percent; otherwise `go` (or
 * the configured plan) is used.
 */
async function buildHistory(apiKey, requestedPlan, usageEndpoint) {
  const [usageResult, modelsResult, meResult] = await Promise.all([
    fetchUpstream(usageEndpoint, apiKey, REQUEST_TIMEOUT_MS),
    fetchUpstream(MODELS_ENDPOINT, undefined, REQUEST_TIMEOUT_MS),
    fetchUpstream(ME_ENDPOINT, apiKey, REQUEST_TIMEOUT_MS),
  ])
  if (usageResult.status !== 200) return upstreamFailure('usage request', usageResult)
  if (modelsResult.status !== 200) return upstreamFailure('models request', modelsResult)
  if (meResult.status !== 200) return upstreamFailure('account request', meResult)

  let usage
  let models
  let account
  try { usage = JSON.parse(usageResult.body) } catch (error) { return { status: 502, payload: { error: 'usage response is not JSON' } } }
  try { models = JSON.parse(modelsResult.body) } catch (error) { return { status: 502, payload: { error: 'models response is not JSON' } } }
  try { account = JSON.parse(meResult.body) } catch (error) { return { status: 502, payload: { error: 'account response is not JSON' } } }
  const credential = account && account.credential
  const ownerId = (credential && credential.user && credential.user.id)
    || (credential && credential.service_account && credential.service_account.id)
  if (typeof ownerId !== 'string' || ownerId === '') {
    return { status: 502, payload: { error: 'cannot identify the account that owns the API key' } }
  }

  // Ask the export for this owner's rows only: workspace exports can contain
  // other members' usage, and a Go Teams allowance is per member.
  const exportResult = await fetchUpstream(`${EXPORT_ENDPOINT}&user_id=${encodeURIComponent(ownerId)}`, apiKey, EXPORT_TIMEOUT_MS)
  if (exportResult.status !== 200) return upstreamFailure('usage export', exportResult)
  const monthly = usage && usage.usage && usage.usage.monthly
  if (!monthly || !monthly.resetsAt) return { status: 502, payload: { error: 'usage response has no monthly meter' } }
  const livePercent = Number(monthly.percent)
  if (!Number.isFinite(livePercent) || livePercent < 0) {
    return { status: 502, payload: { error: 'usage response has an invalid monthly percent' } }
  }
  const periodEnd = new Date(monthly.resetsAt)
  if (Number.isNaN(periodEnd.getTime())) return { status: 502, payload: { error: 'usage response has an invalid monthly resetsAt' } }
  const periodStart = previousUtcMonth(periodEnd)
  const startKey = utcDayKey(periodStart)
  const endKey = utcDayKey(periodEnd)
  const now = new Date()
  const todayKey = utcDayKey(now)
  const lastKey = todayKey > endKey ? endKey : todayKey

  const limits = {}
  const list = Array.isArray(models && models.data) ? models.data : (Array.isArray(models) ? models : [])
  for (const model of list) {
    const monthlyLimits = (model && model.go && model.go.monthly_usage) || {}
    for (const [planName, limit] of Object.entries(monthlyLimits)) {
      const value = Number(limit)
      if (value > 0 && model && typeof model.id === 'string') {
        limits[planName] = limits[planName] || {}
        limits[planName][model.id] = value
      }
    }
  }

  const rows = parseCsv(exportResult.body)
  const header = rows.shift() || []
  const column = {}
  header.forEach((name, index) => { column[name] = index })
  const { day: dayIndex, user_id: userIndex, provider: providerIndex, model: modelIndex, cost_usd: costIndex } = column
  if (dayIndex === undefined || providerIndex === undefined || modelIndex === undefined || costIndex === undefined) {
    return { status: 502, payload: { error: 'usage export has an unexpected CSV header' } }
  }
  const dailyModelCost = new Map()
  for (const row of rows) {
    if (!row || row[providerIndex] !== 'opencode-go') continue
    if (userIndex !== undefined && row[userIndex] !== ownerId) continue
    const day = row[dayIndex]
    if (!day || day < startKey || day > endKey) continue
    const cost = Number(row[costIndex])
    if (!Number.isFinite(cost) || cost < 0) continue
    const model = row[modelIndex]
    let dayMap = dailyModelCost.get(day)
    if (!dayMap) { dayMap = new Map(); dailyModelCost.set(day, dayMap) }
    dayMap.set(model, (dayMap.get(model) || 0) + cost)
  }

  const dayPercent = (planName, dayMap) => {
    const planLimits = limits[planName]
    if (!planLimits || !dayMap) return 0
    let total = 0
    for (const [model, cost] of dayMap) {
      const limit = planLimits[model]
      if (limit > 0) total += (cost / limit) * 100
    }
    return total
  }
  const periodTotal = (planName) => {
    let total = 0
    for (const [day, dayMap] of dailyModelCost) {
      if (day >= startKey && day <= endKey) total += dayPercent(planName, dayMap)
    }
    return total
  }

  const plans = Object.keys(limits)
  let plan = typeof requestedPlan === 'string' ? requestedPlan : 'auto'
  if (plan === 'auto' || !plans.includes(plan)) {
    // The live meter is a whole number, so only a single candidate inside its
    // rounding interval identifies the plan; with several candidates early in
    // the cycle the default is used and the user can pin the plan in Configure.
    const matches = plans.filter(candidate => Math.abs(periodTotal(candidate) - livePercent) <= PLAN_ROUNDING_TOLERANCE)
    plan = matches.length === 1 ? matches[0] : (plans.includes('go') ? 'go' : plans[0])
  }
  if (!plan || !limits[plan]) return { status: 502, payload: { error: 'model list has no Go monthly limits' } }

  const rawDays = []
  let cumulative = 0
  const historyEnd = lastKey < startKey ? startKey : lastKey
  for (let key = startKey; key <= historyEnd; key = nextUtcDayKey(key)) {
    const percent = dayPercent(plan, dailyModelCost.get(key) || null)
    cumulative += percent
    rawDays.push({ day: key, percent, cumulative })
  }

  // Anchor the series to the live monthly meter. A positive delta is mostly
  // usage from before a mid-day renewal sitting in the first UTC day; remove
  // it from the earliest days. A negative delta (rounding or export lag) goes
  // onto the latest day so the last point still equals the live percent.
  let adjust = cumulative - livePercent
  if (adjust > 0) {
    for (const entry of rawDays) {
      if (adjust <= 0) break
      const take = Math.min(entry.percent, adjust)
      entry.percent -= take
      adjust -= take
    }
  } else if (adjust < 0 && rawDays.length > 0) {
    rawDays[rawDays.length - 1].percent += -adjust
  }
  const days = []
  cumulative = 0
  for (const entry of rawDays) {
    cumulative += entry.percent
    days.push({ day: entry.day, percent: round(entry.percent, 2), cumulative: round(cumulative, 2) })
  }
  const usedPercent = round(cumulative, 2)
  const elapsedMs = Math.max(0, Math.min(now.getTime(), periodEnd.getTime()) - periodStart.getTime())
  const elapsedDays = elapsedMs / DAY_MS
  const remainingDays = Math.max(0, (periodEnd.getTime() - now.getTime()) / DAY_MS)
  const avgPerDay = elapsedDays > 0 ? usedPercent / elapsedDays : 0
  const projectedPercent = round(usedPercent + avgPerDay * remainingDays, 2)
  return {
    status: 200,
    payload: {
      plan,
      resetsAt: periodEnd.toISOString(),
      periodStart: periodStart.toISOString(),
      today: lastKey,
      usedPercent,
      avgPerDay: round(avgPerDay, 2),
      projectedPercent,
      elapsedDays: round(elapsedDays, 1),
      remainingDays: round(remainingDays, 1),
      days,
    },
  }
}

function sendResult(res, result) {
  if (res.destroyed || res.writableEnded) return
  res.statusCode = result.status
  res.setHeader('content-type', result.contentType)
  res.setHeader('cache-control', 'no-store')
  res.end(result.body)
}

export function apply(ctx, config) {
  // The widget and the sidebar panel poll independently, and every open window
  // adds another client: share one upstream request and reuse a fresh result.
  let cached = null
  let inFlight = null
  let inFlightKey = null
  let inFlightEndpoint = null

  const handler = async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 405, { error: 'method not allowed' })
      return
    }
    let apiKey
    try {
      apiKey = await resolveApiKey(ctx, config)
    } catch (error) {
      sendJson(res, 500, { error: `cannot read credential: ${(error && error.message) || error}` })
      return
    }
    if (apiKey === undefined) {
      sendJson(res, 409, {
        error: `no API key: set ${readValue(config.apiKeyEnv) || DEFAULT_CREDENTIAL} as a DSH credential`,
      })
      return
    }
    // The cached payload belongs to one credential and endpoint: a rotated key must
    // not be answered with numbers fetched under the previous one.
    const endpoint = readValue(config.endpoint) || DEFAULT_ENDPOINT
    // A manual refresh bypasses the short cache.
    const force = typeof req.url === 'string' && req.url.includes('force=1')
    const ttl = cacheTtlMs(config)
    if (!force && cached !== null && cached.key === apiKey && cached.endpoint === endpoint && Date.now() - cached.at < ttl) {
      sendResult(res, cached)
      return
    }
    let result
    if (inFlight !== null && inFlightKey === apiKey && inFlightEndpoint === endpoint) {
      result = await inFlight
    } else {
      const pending = fetchUpstream(endpoint, apiKey)
        .then((outcome) => {
          if (outcome.status === 200) cached = { ...outcome, at: Date.now(), key: apiKey, endpoint }
          return outcome
        })
        .finally(() => {
          if (inFlight === pending) {
            inFlight = null
            inFlightKey = null
            inFlightEndpoint = null
          }
        })
      inFlight = pending
      inFlightKey = apiKey
      inFlightEndpoint = endpoint
      result = await pending
    }
    sendResult(res, result)
  }

  // History scans a 90-day export, so it is cached longer and shared the same
  // way; a manual Refresh bypasses it and a rotated key never sees old data.
  let historyCached = null
  let historyInFlight = null
  let historyInFlightKey = null

  const historyHandler = async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 405, { error: 'method not allowed' })
      return
    }
    let apiKey
    try {
      apiKey = await resolveApiKey(ctx, config)
    } catch (error) {
      sendJson(res, 500, { error: `cannot read credential: ${(error && error.message) || error}` })
      return
    }
    if (apiKey === undefined) {
      sendJson(res, 409, {
        error: `no API key: set ${readValue(config.apiKeyEnv) || DEFAULT_CREDENTIAL} as a DSH credential`,
      })
      return
    }
    const endpoint = readValue(config.endpoint) || DEFAULT_ENDPOINT
    const requestedPlan = readValue(config.plan) || 'auto'
    const force = typeof req.url === 'string' && req.url.includes('force=1')
    const cacheKey = `${apiKey}\u0000${requestedPlan}\u0000${endpoint}`
    if (!force && historyCached !== null && historyCached.key === cacheKey && Date.now() - historyCached.at < HISTORY_CACHE_TTL_MS) {
      sendJson(res, historyCached.status, historyCached.payload)
      return
    }
    let outcome
    if (historyInFlight !== null && historyInFlightKey === cacheKey) {
      try { outcome = await historyInFlight } catch (error) {
        outcome = { status: 502, payload: { error: `history request failed: ${(error && error.message) || error}` } }
      }
    } else {
      const pending = buildHistory(apiKey, requestedPlan, endpoint)
        .then((result) => {
          if (result.status === 200) historyCached = { ...result, key: cacheKey, at: Date.now() }
          return result
        })
        .finally(() => {
          if (historyInFlight === pending) { historyInFlight = null; historyInFlightKey = null }
        })
      historyInFlight = pending
      historyInFlightKey = cacheKey
      try { outcome = await pending } catch (error) {
        outcome = { status: 502, payload: { error: `history request failed: ${(error && error.message) || error}` } }
      }
    }
    if (res.destroyed || res.writableEnded) return
    sendJson(res, outcome.status, outcome.payload)
  }

  return ctx.effect(() => {
    const offUsage = ctx.webServer.register({ kind: 'exact', path: ROUTE_PATH, handler })
    const offHistory = ctx.webServer.register({ kind: 'exact', path: HISTORY_ROUTE_PATH, handler: historyHandler })
    return () => {
      offHistory()
      offUsage()
    }
  })
}
