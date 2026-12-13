import { AsyncLocalStorage } from 'node:async_hooks'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const PACKAGE = '@deepseek-ai/dsh-web-deepseek-api'
const ENTRY_ID = 'include:web-deepseek-api'
const OFFICIAL_BASE = 'https://api.deepseek.com/v1/tools'
const KEY_REFS = {
  search: 'WEBSCOPE_SEARCH_DEEPSEEK_API_KEY',
  fetch: 'WEBSCOPE_FETCH_DEEPSEEK_API_KEY',
}
// Cordis 4.1 inlines FiberState.ACTIVE and omits it from the JS exports.
const ACTIVE_FIBER_STATE = 2

function activeEntry(ctx) {
  const entries = ctx.get('loader')?.entries() ?? []
  return [...entries].find(entry => entry.id === ENTRY_ID && entry.options.name === PACKAGE
    && entry.fiber?.state === ACTIVE_FIBER_STATE)
}

async function loadHostPackage() {
  const installDir = process.env.DSH_INSTALL_DIR
    ?? (process.resourcesPath && join(process.resourcesPath, 'app.asar', 'dsh'))
  if (!installDir) throw new Error('Could not locate the DeepSeek Harness installation.')
  const requireFromHost = createRequire(join(installDir, 'package.json'))
  return import(pathToFileURL(requireFromHost.resolve(PACKAGE)).href)
}

function captureProviders(plugin, config, host, operation, getAuth = () => host.deepseekAuth) {
  const providers = {}
  const current = { ...config }
  for (const kind of Object.keys(KEY_REFS)) {
    const base = `${kind}BaseURL`
    const ref = `${kind}ApiKeyEnv`
    current[base] = { get: () => operation.getStore()?.kind === kind ? OFFICIAL_BASE : config[base].get() }
    current[ref] = { get: () => operation.getStore()?.kind === kind ? KEY_REFS[kind] : config[ref].get() }
  }
  // This release's apply only registers provider objects through the supplied web seam.
  plugin.apply({
    get: key => key === 'credentials' && operation.getStore()
      ? operation.getStore().credentials : host.get(key),
    get deepseekAuth() {
      const auth = getAuth()
      if (!auth) throw new Error('Enable the DeepSeek authentication service (deepseekAuth) in DeepSeek Harness.')
      return auth
    },
    web: {
      registerSearchProvider: provider => { providers.search = provider; return () => {} },
      registerFetchProvider: provider => { providers.fetch = provider; return () => {} },
    },
  }, current)
  return providers
}

export function createDeepSeekBackend(ctx, loadPackage = loadHostPackage) {
  // One provider pair per effective config keeps its pacing across operations and override modes.
  const operation = new AsyncLocalStorage()
  const mountedProviders = new WeakMap()
  let hostPackage
  let standaloneProviders
  const load = () => hostPackage ??= loadPackage().catch(error => {
    hostPackage = undefined
    throw error
  })

  async function providersFor(entry) {
    if (!entry) {
      // Only the mounted provider declares deepseekAuth in its Cordis inject list.
      standaloneProviders ??= load().then(plugin =>
        captureProviders(plugin, plugin.Config({}), ctx, operation, () => ctx.get('deepseekAuth')))
        .catch(error => {
          standaloneProviders = undefined
          throw error
        })
      return standaloneProviders
    }
    const { fiber, moduleNamespace } = entry
    const config = fiber.effectiveConfig
    let providers = mountedProviders.get(config)
    if (providers) return providers
    const plugin = typeof moduleNamespace?.apply === 'function' ? moduleNamespace : await load()
    providers = mountedProviders.get(config) ?? captureProviders(plugin, config, fiber.ctx, operation)
    mountedProviders.set(config, providers)
    return providers
  }

  return async (kind, input, exec, signal) => {
    if (!Object.hasOwn(KEY_REFS, kind)) throw new Error('Unsupported DeepSeek web operation.')
    signal?.throwIfAborted()
    const credentials = ctx.get('credentials')
    const override = (await credentials?.describe(KEY_REFS[kind]))?.configured ? { kind, credentials } : undefined
    const entry = activeEntry(ctx)
    if (!entry && !override) throw new Error('Enable the built-in DeepSeek Search and Fetch API plugin or configure the Webscope API key.')
    const provider = (await providersFor(entry))[kind]
    if (!provider) throw new Error('This DeepSeek Harness version does not provide the requested DeepSeek web capability.')
    signal?.throwIfAborted()
    const agents = (entry?.fiber.ctx ?? ctx).get('agents')
    const dispatch = () => operation.run(override, async () => {
      if (!provider.available()) throw new Error('Check the DeepSeek web API settings for the requested operation.')
      if (kind === 'search') {
        const { content, sources, truncated } = await provider.search({ query: input }, signal)
        return { content, sources, truncated }
      }
      const { url, body, truncated } = await provider.fetch({ url: input }, signal)
      // The API only returns the requested URL and Markdown. Its HTTP 200 carries no site status.
      return { url, statusCode: null, markdown: body.content, truncated, incomplete: false }
    })
    return exec?.agent && agents && agents.currentInitiator() !== exec.agent
      ? agents.withInitiator(exec.agent, dispatch) : dispatch()
  }
}
