import { createHash } from 'node:crypto'
import { hasUnresolvedJsShell, normalizeUrl, PAGE_FORMATS } from './firecrawl.js'
import { publicTarget } from './public-http.js'
import { createDeepSeekBackend } from './deepseek.js'
import { resolveSelectedApi } from './selected-api.js'
import { runWebApi } from './web-api.js'

export const SEARCH_MODES = ['auto', 'selected', 'deepseek', 'custom']
export const FETCH_MODES = ['auto', 'local', 'selected', 'deepseek', 'custom']
const AUTO_ORDER = { search: ['selected', 'deepseek'], fetch: ['local', 'selected', 'deepseek'] }
const BACKEND_LABELS = { local: 'Firecrawl Local', selected: 'Selected API', deepseek: 'DeepSeek API' }
const API_TIMEOUT_MS = 22_000
const MAX_MARKDOWN_LENGTH = 60_000

export function configValue(config, key, fallback) {
  const field = config[key]
  return (typeof field?.get === 'function' ? field.get() : field) ?? fallback
}

export function createWebBackends(ctx, config, localFetch) {
  const logger = ctx.logger?.('webscope')
  const deepseek = createDeepSeekBackend(ctx)
  const setting = (key, fallback) => configValue(config, key, fallback)

  async function custom(kind, exec) {
    let endpoint
    try { endpoint = normalizeUrl(setting(`${kind}Url`, '').trim()) }
    catch { throw new Error('Set a complete HTTP(S) POST address in Webscope settings.') }
    const protocol = setting(`${kind}Protocol`, 'responses')
    // A URL edit must never send the saved key for a different endpoint.
    const digest = createHash('sha256').update(endpoint).digest('hex').toUpperCase()
    const ref = `WEBSCOPE_${kind.toUpperCase()}_API_KEY_${digest}`
    const secret = (await ctx.get('credentials')?.resolve(ref))?.value
    if (!secret) throw new Error('Set an API key for this custom endpoint in Webscope settings.')
    const model = exec.agent?.session.requestContext()?.model
    const headers = protocol === 'messages' ? { 'x-api-key': secret } : { authorization: `Bearer ${secret}` }
    return { protocol, endpoint, model, headers }
  }

  async function remote(mode, kind, input, exec, signal, searchRoute) {
    const attempt = AbortSignal.any([signal, AbortSignal.timeout(searchRoute?.protocol === 'responses' ? 40_000 : API_TIMEOUT_MS)])
    attempt.throwIfAborted()
    const started = Date.now()
    let protocol = mode === 'deepseek' ? 'deepseek' : undefined
    let failure
    try {
      if (mode === 'deepseek') return await deepseek(kind, input, exec, attempt)
      const route = searchRoute ?? await (mode === 'custom' ? custom(kind, exec) : resolveSelectedApi(ctx, exec, kind))
      protocol = route.protocol
      return await runWebApi(route, kind, input, attempt)
    } catch (error) {
      failure = attempt.aborted ? 'aborted' : !protocol ? 'route' : 'request'
      signal.throwIfAborted()
      if (attempt.aborted) {
        failure = 'timeout'
        throw new Error('The web API timed out.')
      }
      failure = error?.message?.match(/HTTP \d{3}/)?.[0] ?? failure
      throw error
    } finally {
      logger?.info('Webscope remote %o', { kind, mode, protocol, count: Array.isArray(input) ? input.length : 1,
        failure, elapsedMs: Date.now() - started })
    }
  }

  return {
    async search(queries, exec, signal) {
      const mode = setting('searchMode', 'auto')
      const fallback = () => Promise.all(queries.map(query => remote('deepseek', 'search', query, exec, signal)))
      if (mode === 'deepseek') return fallback()
      let route
      let routeError
      try {
        route = await (mode === 'custom' ? custom('search', exec) : resolveSelectedApi(ctx, exec, 'search'))
      } catch (error) {
        signal.throwIfAborted()
        logger?.info('Webscope search route failed %o', { mode, failure: 'route', count: queries.length })
        routeError = error
      }
      if (!route || route.protocol === 'responses') {
        return choose(mode, 'search', signal, async backend => {
          if (backend === 'deepseek') return fallback()
          if (!route) throw routeError
          const input = queries.length === 1 ? queries[0] : queries
          return [await remote(backend, 'search', input, exec, signal, route)]
        })
      }
      return Promise.all(queries.map(query => choose(mode, 'search', signal, backend =>
        remote(backend, 'search', query, exec, signal, route))))
    },
    async fetch(args, exec, signal) {
      const format = args.format ?? 'markdown'
      if (!PAGE_FORMATS.includes(format)) throw new Error('Invalid Webscope fetch format.')
      const mode = setting('fetchMode', 'auto')
      if (mode === 'local' || format !== 'markdown' || args.fullPage) return localFetch(args, exec, signal)
      const url = publicTarget(args.url).href
      let partial
      return choose(mode, 'fetch', signal, async backend => {
        if (backend === 'local') {
          const page = await localFetch(args, exec, signal)
          if (page.statusCode >= 200 && page.statusCode < 300 && page.markdown.trim()) {
            if (!hasUnresolvedJsShell(page)) return page
            partial = page
            throw new Error('The page was still waiting for its JavaScript content.')
          }
          throw new Error('No Markdown content was available from the page.')
        }
        const page = await remote(backend, 'fetch', url, exec, signal)
        if (typeof page.markdown !== 'string' || !page.markdown.trim()) {
          throw new Error('The web API returned no page content.')
        }
        const markdown = clipText(page.markdown, MAX_MARKDOWN_LENGTH)
        return {
          url: publicTarget(page.url ?? url).href,
          statusCode: page.statusCode ?? null,
          markdown,
          truncated: Boolean(page.truncated || markdown !== page.markdown),
          incomplete: Boolean(page.incomplete),
          ...(page.modelAssisted ? { modelAssisted: true } : {}),
        }
      }).catch(error => {
        signal.throwIfAborted()
        if (partial) return partial
        throw error
      })
    },
  }
}

async function choose(mode, kind, signal, run) {
  signal.throwIfAborted()
  if (mode !== 'auto') return run(mode)
  const failures = []
  for (const backend of AUTO_ORDER[kind]) {
    try { return await run(backend) }
    catch (error) {
      signal.throwIfAborted()
      failures.push(`${BACKEND_LABELS[backend]}: ${error instanceof Error ? error.message : 'Request failed.'}`)
    }
  }
  throw new Error(failures.join('\n'))
}

export function clipText(value, limit) {
  return value.length > limit ? value.slice(0, limit).replace(/[\uD800-\uDBFF]$/u, '') : value
}
