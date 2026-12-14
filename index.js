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
const REQUEST_TIMEOUT_MS = 10000
const CACHE_TTL_MS = 30000
const MIN_CACHE_TTL_MS = 5000

export const inject = ['webServer', 'credentials']

export const Config = z.object({
  // Volatile fields are the only ones a settings form can expose; the handler reads
  // them through readValue() so an edit applies without reloading the plugin.
  endpoint: z.string().volatile().description('Usage endpoint').default(DEFAULT_ENDPOINT),
  apiKeyEnv: z.string().volatile().role('credential-ref').description('API key credential').default(DEFAULT_CREDENTIAL),
  refreshSeconds: z.number().volatile().description('Refresh interval in seconds').step(1).min(30).default(300),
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
async function fetchUsage(endpoint, apiKey) {
  const controller = new AbortController()
  let timedOut = false
  const timeout = setTimeout(() => { timedOut = true; controller.abort() }, REQUEST_TIMEOUT_MS)
  try {
    const upstream = await fetch(endpoint, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    })
    return {
      status: upstream.status,
      body: await upstream.text(),
      contentType: upstream.headers.get('content-type') || 'application/json; charset=utf-8',
    }
  } catch (error) {
    return {
      status: timedOut ? 504 : 502,
      body: JSON.stringify({
        error: timedOut ? 'usage request timed out' : `usage request failed: ${(error && error.message) || error}`,
      }),
      contentType: 'application/json; charset=utf-8',
    }
  } finally {
    clearTimeout(timeout)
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
      const pending = fetchUsage(endpoint, apiKey)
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

  return ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: ROUTE_PATH, handler }))
}
