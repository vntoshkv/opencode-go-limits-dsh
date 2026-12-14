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

const DEFAULT_ENDPOINT = 'https://opencode.ai/inference/go/v1/usage'
const DEFAULT_CREDENTIAL = 'OPENCODE_GO_API_KEY'
const ROUTE_PATH = '/plugins/opencode-go-limits/usage'
const REQUEST_TIMEOUT_MS = 10000

export const inject = ['webServer', 'credentials']

export const Config = z.object({
  endpoint: z.string().default(DEFAULT_ENDPOINT),
  apiKeyEnv: z.string().role('credential-ref').default(DEFAULT_CREDENTIAL),
  apiKey: z.string().role('secret').default(''),
  refreshSeconds: z.number().step(1).min(30).default(300),
})

async function resolveApiKey(ctx, config) {
  if (typeof config.apiKey === 'string' && config.apiKey.trim() !== '') return config.apiKey.trim()
  const name = typeof config.apiKeyEnv === 'string' ? config.apiKeyEnv.trim() : ''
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

export function apply(ctx, config) {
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
        error: `no API key: set ${config.apiKeyEnv || DEFAULT_CREDENTIAL} as a DSH credential or enter one in the plugin settings`,
      })
      return
    }
    // Bound the upstream call: a stalled endpoint must not keep the route response
    // open forever, and a browser that went away must not leave a request hanging.
    const controller = new AbortController()
    let timedOut = false
    const timeout = setTimeout(() => { timedOut = true; controller.abort() }, REQUEST_TIMEOUT_MS)
    const onClose = () => controller.abort()
    res.on('close', onClose)
    let upstream
    try {
      upstream = await fetch(config.endpoint || DEFAULT_ENDPOINT, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: controller.signal,
      })
    } catch (error) {
      if (timedOut && !res.destroyed) {
        sendJson(res, 504, { error: 'usage request timed out' })
      } else if (!res.destroyed && !res.writableEnded) {
        sendJson(res, 502, { error: `usage request failed: ${(error && error.message) || error}` })
      }
      return
    } finally {
      clearTimeout(timeout)
      res.off('close', onClose)
    }
    const body = await upstream.text()
    res.statusCode = upstream.status
    res.setHeader('content-type', upstream.headers.get('content-type') || 'application/json; charset=utf-8')
    res.setHeader('cache-control', 'no-store')
    res.end(body)
  }

  return ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: ROUTE_PATH, handler }))
}
