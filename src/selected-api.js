import { createRequire, findPackageJSON } from 'node:module'
import { isAbsolute, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const PI_OWNER = '@deepseek-ai/dsh-llm-pi-ai'
const DEEPSEEK_OFFICIAL = '@deepseek-ai/dsh-llm-deepseek-api-key'
const DEEPSEEK_ACCOUNT = '@deepseek-ai/dsh-llm-deepseek-account'
const DEEPSEEK_ORIGIN = 'https://api.deepseek.com'
const ACTIVE_FIBER = 2
const PI_APIS = {
  'openai-responses': { protocol: 'responses', path: '/responses', keyHeader: 'authorization' },
  'anthropic-messages': { protocol: 'messages', path: '/v1/messages', keyHeader: 'x-api-key' },
}

export function callingModel(exec) {
  const route = exec?.agent?.session.requestContext()
  return route?.provider && route.model ? { provider: route.provider, model: route.model } : undefined
}

export async function resolveSelectedApi(ctx, exec, kind) {
  const route = callingModel(exec)
  if (!route) throw new Error('Selected API needs the model route recorded for the calling agent.')
  if (kind !== 'search' && kind !== 'fetch') throw new Error('Unknown Webscope API operation.')

  const llm = ctx.get('llm')
  const loader = ctx.get('loader')
  const settings = llm?.listConfigurableProviders().find(entry => entry.provider === route.provider)
  if (!settings || !loader || !llm.listProviders().some(entry => entry.id === route.provider)) {
    throw new Error('The calling model provider has no active configuration for Selected API.')
  }
  const deepseekOwner = route.provider === 'deepseek-official' ? DEEPSEEK_OFFICIAL
    : route.provider === 'deepseek-account' ? DEEPSEEK_ACCOUNT : undefined
  const path = settings.settingsPath
  const owner = path.length === 0 ? deepseekOwner
    : path.length === 2 && path[0] === 'providers' && path[1] === route.provider ? PI_OWNER : undefined
  const entry = owner && Array.from(loader.entries()).find(entry =>
    entry.options.id === settings.settingsNs && entry.options.name === owner && entry.fiber?.state === ACTIVE_FIBER)
  if (!entry) throw new Error('The calling model provider is unsupported by Selected API.')

  const hostRequire = requireFromOwner(entry, owner)
  return owner === PI_OWNER
    ? resolvePiApi(entry, hostRequire, route, exec)
    : resolveDeepSeekApi(entry, hostRequire, route, kind, owner === DEEPSEEK_ACCOUNT)
}

function requireFromOwner(entry, owner) {
  // Resolve from the model owner's installation, including the desktop ASAR.
  const anchors = [entry.parent?.tree?.ctx?.baseUrl,
    process.resourcesPath && resolve(process.resourcesPath, 'app.asar', 'dsh', 'package.json'),
    process.argv[1], import.meta.url]
  for (const anchor of anchors) {
    if (typeof anchor !== 'string' || (!anchor.startsWith('file:') && !isAbsolute(anchor))) continue
    try {
      const from = createRequire(anchor.startsWith('file:') ? new URL(anchor) : anchor)
      return createRequire(from.resolve(owner))
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND') throw error
    }
  }
  throw new Error('Selected API could not locate the calling model provider’s installed packages.')
}

function hostImport(hostRequire, name) {
  return import(pathToFileURL(hostRequire.resolve(name)).href)
}

function endpointBase(baseURL) {
  let url
  try { url = new URL(baseURL) } catch { throw new Error('The calling model has an invalid API base URL.') }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('The calling model’s API base URL is unsupported by Selected API.')
  }
  return url
}

async function resolveDeepSeekApi(entry, hostRequire, { model }, kind, usesAccount) {
  const config = entry.fiber.effectiveConfig
  const ownerCtx = entry.fiber.ctx
  const provider = entry.moduleNamespace
  const { launchEnvironmentOf } = await hostImport(hostRequire, '@deepseek-ai/dsh-launch-environment')
  const environment = launchEnvironmentOf(ownerCtx)
  const connection = usesAccount
    ? provider.resolveAccountOptions(provider.plainAccountOptions(config), environment).protocol
    : provider.resolveAdapterOptions(provider.plainOptions(config), environment)
  const base = endpointBase(connection.baseURL)
  // Only the official Messages route has a known mapping to the standalone tools API.
  if (base.origin !== DEEPSEEK_ORIGIN || !['/anthropic', '/anthropic/v1'].includes(base.pathname.replace(/\/+$/, ''))) {
    throw new Error('Selected API requires the official DeepSeek Messages base URL for DeepSeek web tools.')
  }
  const endpoint = `${DEEPSEEK_ORIGIN}/v1/tools/${kind}`
  const auth = await hostImport(hostRequire, '@deepseek-ai/dsh-llm-deepseek')
  const secret = usesAccount ? await auth.resolveDeepSeekAccountToken(ownerCtx, endpoint)
    : await auth.resolveDeepSeekApiKey(ownerCtx, connection.apiKeyEnv)
  if (!secret) throw new Error(usesAccount ? 'Sign in to DeepSeek for the calling model’s account route.'
    : 'Set the API key configured for the calling DeepSeek model.')
  const headers = usesAccount ? { 'x-dsh-auth-token': secret } : { authorization: `Bearer ${secret}` }
  return { protocol: 'deepseek', endpoint, model, headers }
}

export function checkedApiKey(raw, ref, credentials, llm) {
  if (typeof credentials.normalizeApiKey === 'function') {
    const result = credentials.normalizeApiKey(raw)
    if (result.ok) return result.value
    throw new Error('The calling model provider’s API key is invalid.')
  }
  // DSH 0.3 kept validation in the LLM package.
  if (typeof llm.assertUsableApiKey === 'function') return llm.assertUsableApiKey(raw, 'webscope', ref)
  throw new Error('The host does not provide API key validation.')
}

async function resolvePiApi(entry, hostRequire, { provider, model }, exec) {
  const profiles = entry.fiber.effectiveConfig.providers.get()
  const profile = Object.hasOwn(profiles, provider) ? structuredClone(profiles[provider]) : undefined
  if (!profile) throw new Error('The calling model’s provider profile is unavailable.')
  const piPackage = findPackageJSON('@earendil-works/pi-ai', pathToFileURL(hostRequire.resolve(PI_OWNER)))
  if (!piPackage) throw new Error('Selected API could not locate the calling model’s pi-ai catalog.')
  const [catalog, llm, launch, credentialsModule] = await Promise.all([
    import(new URL('./dist/providers/all.js', pathToFileURL(piPackage)).href),
    hostImport(hostRequire, '@deepseek-ai/dsh-llm'),
    hostImport(hostRequire, '@deepseek-ai/dsh-launch-environment'),
    hostImport(hostRequire, '@deepseek-ai/dsh-credentials'),
  ])
  const installed = catalog.builtinProviders().find(item => item.id === provider)
  const defaults = installed ? catalog.getBuiltinModels(provider) : []
  const catalogModel = defaults.find(item => item.id === model)
  const offered = profile.models?.length ? profile.models.filter(item => item.id === model).length === 1 : !!catalogModel
  if (!offered) throw new Error('The calling model is unavailable in its current provider profile.')
  const sharedApis = new Set(defaults.map(item => item.api))
  const api = profile.api ?? catalogModel?.api ?? (sharedApis.size === 1 ? sharedApis.values().next().value : undefined)
  const spec = Object.hasOwn(PI_APIS, api) ? PI_APIS[api] : undefined
  if (!spec || (installed && provider !== 'openai' && provider !== 'anthropic')) {
    throw new Error('Selected API supports OpenAI Responses and Anthropic Messages with standard API authentication.')
  }
  const baseURL = profile.baseURL ?? catalogModel?.baseUrl ?? installed?.baseUrl
  const base = endpointBase(baseURL)
  const endpoint = `${base.href.replace(/\/$/, '')}${spec.path}`
  const ownerCtx = entry.fiber.ctx
  const credentials = ownerCtx.get('credentials')
  const environment = launch.launchEnvironmentOf(ownerCtx)
  let apiKey
  let authHeaders
  if (profile.apiKeyEnv !== undefined) {
    const ref = credentialsModule.credentialRef(profile.apiKeyEnv)
    const hit = credentials ? await credentials.resolve(ref) : environment.get(ref)
    if (!hit?.value) throw new Error('Set the API key configured for the calling model provider.')
    apiKey = checkedApiKey(hit.value, ref, credentialsModule, llm)
  } else {
    const stored = credentials && credentialsModule.isCredentialKeySegment(provider)
      ? await credentials.readRecord(entry.moduleNamespace.recordKeyFor(provider)) : undefined
    if (stored && stored.kind !== 'api-key') throw new Error('Selected API requires a standard API key or API authentication headers for this provider.')
    if (installed) {
      const result = await installed.auth.apiKey.resolve({
        ctx: { env: async name => (await credentials?.resolve(name))?.value ?? environment.get(name)?.value },
        credential: stored && { type: 'api_key', key: stored.key, env: stored.env },
        signal: exec.signal ?? new AbortController().signal,
      })
      if (!result) throw new Error('Set the calling model provider’s API credential.')
      if (result.auth.baseUrl || (!result.auth.apiKey && !result.auth.headers)) {
        throw new Error('The calling model provider’s authentication method is unsupported by Selected API.')
      }
      apiKey = result.auth.apiKey
      authHeaders = result.auth.headers
    } else apiKey = stored?.key
  }

  if (apiKey && (spec.protocol === 'messages' && apiKey.includes('sk-ant-oat')
    || provider === 'openai' && baseURL === 'https://api.openai.com/v1' && !apiKey.startsWith('sk-'))) {
    throw new Error('Selected API requires a standard API key for the calling model provider.')
  }
  try {
    const prepared = new Headers()
    for (const [name, value] of Object.entries(profile.headers ?? {})) prepared.set(name, value)
    const sessionId = exec.agent?.session.id
    const request = Object.freeze({ provider, model, baseURL, ...(sessionId === undefined ? {} : { sessionId }) })
    const requestHeaders = ownerCtx.waterfall('llm-pi-ai/request-headers', request, prepared, () => prepared)
    const headers = new Headers()
    if (apiKey) headers.set(spec.keyHeader, spec.protocol === 'messages' ? apiKey : `Bearer ${apiKey}`)
    for (const source of [authHeaders, catalogModel?.headers, Object.fromEntries(requestHeaders), llm.attributionHeaders()]) {
      for (const [name, value] of Object.entries(source ?? {})) headers.set(name, value)
    }
    const authNames = ['authorization', 'cf-aig-authorization']
    if (spec.protocol === 'messages') authNames.push('x-api-key')
    if (authNames.some(name => headers.get(name))) {
      return { protocol: spec.protocol, endpoint, model, headers: Object.fromEntries(headers) }
    }
  } catch {
    throw new Error('Could not prepare the calling model provider’s API headers.')
  }
  throw new Error('The calling model provider has no usable API authentication for Selected API.')
}
