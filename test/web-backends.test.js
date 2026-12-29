import assert from 'node:assert/strict'
import test from 'node:test'
import { createDeepSeekBackend } from '../src/deepseek.js'
import { scrapePage } from '../src/firecrawl.js'
import { createWebBackends } from '../src/web-backends.js'
import { runWebApi } from '../src/web-api.js'
import { searchTool } from '../src/search.js'
import { checkedApiKey } from '../src/selected-api.js'

const pageUrl = 'https://example.com/article'
const apiUrl = 'https://api.example.com/custom/v1'
const apiDigest = '600257B7887ABE68118E6AE0C917CDEE78FFF24D0AFE3E28CFFA165389736589'
const signal = new AbortController().signal
const exec = { agent: { session: { requestContext: () => ({ provider: 'example', model: 'example-model' }) } } }
const source = { url: pageUrl, title: 'Article' }

function sse(...events) {
  return new Response(events.map(event => `data: ${JSON.stringify(event)}\r\n\r\n`).join(''), {
    headers: { 'content-type': 'text/event-stream; charset=utf-8' },
  })
}

function outputText(text, annotations = []) {
  return { type: 'message', content: [{ type: 'output_text', text, annotations }] }
}

test('custom Responses sends the selected model and only the search credential to the configured full URL', async t => {
  const citation = { type: 'url_citation', ...source }
  const call = { type: 'web_search_call', status: 'completed', action: { type: 'search', sources: [source] } }
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, apiUrl)
    assert.equal(options.method, 'POST')
    assert.equal(options.redirect, 'error')
    assert.equal(options.headers.authorization, 'Bearer search-key')
    assert.equal(options.headers.accept, 'text/event-stream')
    const body = JSON.parse(options.body)
    assert.equal(body.model, 'example-model')
    assert.match(body.input, /public query$/)
    assert.deepEqual(body.tools, [{ type: 'web_search' }])
    return sse(
      { type: 'response.output_item.done', output_index: 0, item: call },
      { type: 'response.output_item.done', output_index: 1, item: outputText('Search summary', [citation]) },
      { type: 'response.completed', response: { status: 'completed', output: [] } },
    )
  })
  const savedRef = `WEBSCOPE_SEARCH_API_KEY_${apiDigest}`
  const requestedRefs = []
  const ctx = { get: name => name === 'credentials' ? { resolve: async ref => {
    requestedRefs.push(ref)
    return ref === savedRef ? { value: 'search-key' } : undefined
  } } : undefined }
  const config = { searchMode: 'custom', searchUrl: `${apiUrl}#fragment` }
  const api = createWebBackends(ctx, config, assert.fail)
  assert.deepEqual(await api.search(['public query'], exec, signal), [{
    content: 'Search summary', sources: [citation, source], truncated: false,
  }])
  assert.deepEqual(requestedRefs, [savedRef])
  config.searchUrl = `${apiUrl}/other`
  await assert.rejects(api.search(['public query'], exec, signal), /Set an API key/)
  assert.notEqual(requestedRefs.at(-1), savedRef)
})

test('Responses fetch requires proof of opening the exact URL', async t => {
  let target = `${pageUrl}/different`
  t.mock.method(globalThis, 'fetch', async () => sse({
    type: 'response.completed', response: { status: 'completed', output: [
      { type: 'web_search_call', status: 'completed', action: { type: 'open_page', url: target } },
      outputText('# Page'),
    ] },
  }))
  const route = { protocol: 'responses', endpoint: apiUrl, model: 'example-model' }
  await assert.rejects(runWebApi(route, 'fetch', pageUrl, signal), /did not confirm opening/)
  target = pageUrl
  assert.deepEqual(await runWebApi(route, 'fetch', pageUrl, signal), {
    url: pageUrl, markdown: '# Page', modelAssisted: true, truncated: false,
  })
})

test('custom Messages extracts the fetched document and keeps Firecrawl for other formats', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, apiUrl)
    assert.equal(options.headers['x-api-key'], 'fetch-key')
    const body = JSON.parse(options.body)
    assert.deepEqual(body.tools[0].allowed_domains, ['example.com'])
    assert.match(body.messages[0].content, /https:\/\/example\.com\/article$/)
    return Response.json({ content: [{ type: 'web_fetch_tool_result', content: {
      type: 'web_fetch_result', url: pageUrl, content: { source: { type: 'text', data: '# Remote page' } },
    } }] })
  })
  const ctx = { get: name => name === 'credentials' ? { resolve: async ref => {
    assert.equal(ref, `WEBSCOPE_FETCH_API_KEY_${apiDigest}`)
    return { value: 'fetch-key' }
  } } : undefined }
  const config = { fetchMode: 'custom', fetchProtocol: 'messages', fetchUrl: apiUrl }
  const api = createWebBackends(ctx, config, args => args)
  assert.deepEqual(await api.fetch({ url: pageUrl }, exec, signal), {
    url: pageUrl, statusCode: null, markdown: '# Remote page', incomplete: false, truncated: false,
  })
  for (const options of [{ format: 'html' }, { format: 'rawHtml' }, { format: 'links' }, { fullPage: true }]) {
    const args = { url: pageUrl, ...options }
    assert.equal(await api.fetch(args, exec, signal), args)
  }
  await assert.rejects(api.fetch({ url: 'http://127.0.0.1/' }, exec, signal), /public HTTP/)
  assert.equal(fetch.mock.callCount(), 1)
})

test('Auto routing passes DeepSeek auth to the official search and fetch providers', async () => {
  const calls = []
  const authCalls = []
  let localStatus = 200
  let deepseekMarkdown = '# DeepSeek page'
  const deepseekAuth = {
    candidates(request) {
      authCalls.push(['candidates', request])
      return [{ operation: request.operation }]
    },
    routeKind(route) {
      authCalls.push(['routeKind', route])
      return route.operation
    },
  }
  const host = { get: service => service === 'agents' ? {
    currentInitiator: () => ({ id: 'parent' }),
    withInitiator: (agent, run) => {
      assert.equal(agent, exec.agent)
      return run()
    },
  } : undefined, deepseekAuth }
  const entry = {
    id: 'include:web-deepseek-api', options: { name: '@deepseek-ai/dsh-web-deepseek-api' },
    fiber: { state: 2, effectiveConfig: {}, ctx: host },
    moduleNamespace: { apply(ctx) {
      const available = operation => {
        const [route] = ctx.deepseekAuth.candidates({ operation })
        return ctx.deepseekAuth.routeKind(route) === operation
      }
      ctx.web.registerSearchProvider({ available: () => available('search'), search: async () => {
        calls.push('deepseek search')
        return { sources: [source] }
      } })
      ctx.web.registerFetchProvider({ available: () => available('fetch'), fetch: async () => {
        calls.push('deepseek fetch')
        return { url: pageUrl, body: { content: deepseekMarkdown } }
      } })
    } },
  }
  const ctx = { get: name => name === 'loader' ? { entries: () => [entry] } : undefined }
  const localFetch = async () => {
    calls.push('local fetch')
    return { url: pageUrl, statusCode: localStatus, markdown: '# Firecrawl page', incomplete: false, truncated: false }
  }
  const api = createWebBackends(ctx, {}, localFetch)
  assert.equal((await api.fetch({ url: pageUrl }, exec, signal)).markdown, '# Firecrawl page')
  assert.deepEqual(calls, ['local fetch'])
  localStatus = 403
  assert.equal((await api.fetch({ url: pageUrl }, exec, signal)).markdown, '# DeepSeek page')
  assert.deepEqual((await api.search(['public query'], exec, signal))[0].sources, [source])
  assert.deepEqual(calls, ['local fetch', 'local fetch', 'deepseek fetch', 'deepseek search'])
  assert.deepEqual(authCalls, [
    ['candidates', { operation: 'fetch' }], ['routeKind', { operation: 'fetch' }],
    ['candidates', { operation: 'search' }], ['routeKind', { operation: 'search' }],
  ])

  deepseekMarkdown = '  '
  await assert.rejects(api.fetch({ url: pageUrl }, exec, signal), /Firecrawl Local:[\s\S]*Selected API:[\s\S]*DeepSeek API:.*no page content/)

  calls.length = 0
  const configured = createWebBackends(ctx, { searchMode: 'selected', fetchMode: 'local' }, localFetch)
  assert.equal((await configured.fetch({ url: pageUrl }, exec, signal)).statusCode, 403)
  await assert.rejects(configured.search(['public query'], exec, signal), /no active configuration for Selected API/)
  assert.deepEqual(calls, ['local fetch'])
})

test('standalone DeepSeek providers use optional host auth and separate Webscope keys', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', assert.fail)
  const services = { credentials: { describe: async () => ({ configured: true }) } }
  const ctx = {
    get: key => services[key],
    get deepseekAuth() { assert.fail('Cordis only allows direct access on an injected context') },
  }
  const load = t.mock.fn(async () => ({
    Config: () => ({}),
    apply(ctx, config) {
      const available = kind => ctx.deepseekAuth.candidates({
        destination: { url: `${config[`${kind}BaseURL`].get()}/${kind}` },
        connections: { 'api-key': { reference: config[`${kind}ApiKeyEnv`].get() } },
      }).length > 0
      ctx.web.registerSearchProvider({ available: () => available('search'), search: async () => ({ sources: [source] }) })
      ctx.web.registerFetchProvider({ available: () => available('fetch'), fetch: async () => ({ url: pageUrl, body: { content: '# Page' } }) })
    },
  }))
  const run = createDeepSeekBackend(ctx, load)
  await assert.rejects(run('search', 'query', exec, signal), /DeepSeek authentication service/)
  const calls = []
  services.deepseekAuth = { candidates({ destination, connections }) {
    calls.push([destination.url, connections['api-key'].reference])
    return [{ kind: 'api-key' }]
  } }
  assert.deepEqual((await run('search', 'query', exec, signal)).sources, [source])
  assert.equal((await run('fetch', pageUrl, exec, signal)).markdown, '# Page')
  assert.deepEqual(calls, [
    ['https://api.deepseek.com/v1/tools/search', 'WEBSCOPE_SEARCH_DEEPSEEK_API_KEY'],
    ['https://api.deepseek.com/v1/tools/fetch', 'WEBSCOPE_FETCH_DEEPSEEK_API_KEY'],
  ])
  assert.equal(load.mock.callCount(), 1)
  assert.equal(fetch.mock.callCount(), 0)
})

test('falls back on a confirmed rendered shell and keeps the local partial page if remote routes fail', async () => {
  const envelope = {
    success: true,
    data: {
      source: 'local', markdown: '# Loading', warning: 'The browser result may be incomplete.',
      metadata: { url: pageUrl, statusCode: 200, engine: 'local-browser', renderedJsShellUnresolved: true },
    },
  }
  const localFetch = async () => scrapePage({ spawn: () => ({
    done: Promise.resolve({ exitCode: 0 }),
    terminate: () => {},
    waitForExit: async () => true,
    collected: { stdout: { readFrom: () => ({ text: JSON.stringify(envelope) }) } },
  }) }, pageUrl, [])
  let remoteCalls = 0
  let remoteText = '# Full page'
  let cancelRemote
  const entry = {
    id: 'include:web-deepseek-api', options: { name: '@deepseek-ai/dsh-web-deepseek-api' },
    fiber: { state: 2, effectiveConfig: {}, ctx: { get: () => undefined } },
    moduleNamespace: { apply({ web }) {
      web.registerFetchProvider({ available: () => true, fetch: async () => {
        remoteCalls++
        cancelRemote?.()
        return { url: pageUrl, body: { content: remoteText } }
      } })
    } },
  }
  const ctx = { get: name => name === 'loader' ? { entries: () => [entry] } : undefined }
  const config = { fetchMode: 'auto' }
  const api = createWebBackends(ctx, config, localFetch)
  const args = { url: pageUrl }
  assert.equal((await api.fetch(args, exec, signal)).markdown, '# Full page')
  envelope.data.metadata.engine = 'local-fetch'
  remoteText = ''
  const partial = { url: pageUrl, statusCode: 200, markdown: '# Loading', truncated: false, incomplete: true }
  assert.deepEqual(await api.fetch(args, exec, signal), partial)

  config.fetchMode = 'local'
  assert.deepEqual(await api.fetch(args, exec, signal), partial)
  config.fetchMode = 'auto'
  delete envelope.data.metadata.renderedJsShellUnresolved
  assert.deepEqual(await api.fetch(args, exec, signal), partial)
  assert.equal(remoteCalls, 2)

  envelope.data.metadata.renderedJsShellUnresolved = true
  const caller = new AbortController()
  cancelRemote = () => caller.abort(new Error('Cancelled while fetching remotely'))
  await assert.rejects(api.fetch(args, exec, caller.signal), /Cancelled while fetching remotely/)
})

test('host key validation prefers the new verdict and fails closed on rejection', () => {
  const legacy = { assertUsableApiKey: (raw, name, ref) => [raw, name, ref] }
  const modern = { normalizeApiKey: raw => ({ ok: true, value: raw.trim() }) }
  assert.equal(checkedApiKey(' key ', 'REF', modern, {}), 'key')
  assert.throws(() => checkedApiKey('invalid', 'REF', { normalizeApiKey: () => ({ ok: false }) }, legacy), /invalid/)
  assert.deepEqual(checkedApiKey('key', 'REF', {}, legacy), ['key', 'webscope', 'REF'])
  assert.throws(() => checkedApiKey('key', 'REF', {}, {}), /validation/)
})

test('Responses sends one request per deduplicated batch and logs no input or key', async t => {
  const logs = []
  const ctx = { logger: () => ({ info: (_, fields) => logs.push(fields) }), get: () => ({ resolve: async () => ({ value: 'test-secret' }) }) }
  const api = createWebBackends(ctx, { searchMode: 'custom', searchUrl: apiUrl }, assert.fail)
  const tool = searchTool(api.search, () => [signal])
  const post = t.mock.method(globalThis, 'fetch', async (_, options) => {
    assert.deepEqual(JSON.parse(JSON.parse(options.body).input.split('\n').at(-1)), ['first', 'second'])
    return sse({ type: 'response.completed', response: { output: [
      { type: 'web_search_call', status: 'completed', action: { type: 'search', sources: [source] } }, outputText('Combined'),
    ] } })
  })
  const result = await tool.execute({ queries: ['first', 'second', 'first'] }, exec)
  assert.equal(post.mock.callCount(), 1)
  assert.equal(result.content, 'Combined')
  assert.deepEqual(result.sources, [source])
  assert.deepEqual(logs.map(x => [x.protocol, x.count]), [['responses', 2]])
  assert.doesNotMatch(JSON.stringify(logs), /first|second|test-secret/)
})

test('search merges query results in rank order and preserves cancellation', async () => {
  const tool = searchTool(async (queries, _exec, activeSignal) => queries.map(query => {
    activeSignal.throwIfAborted()
    return { content: `Answer for ${query}`, sources: [
      { url: `https://${query}.example/` }, source, { url: 'javascript:invalid' },
    ] }
  }), execution => [execution.signal])
  const args = { queries: ['first', 'second', 'first'] }
  const result = await tool.execute(args, { signal })
  assert.deepEqual(result.sources, [{ url: 'https://first.example/' }, { url: 'https://second.example/' }, source])
  assert.match(result.content, /Answer for first[\s\S]*Answer for second/)
  await assert.rejects(tool.execute({ queries: [] }, { signal }), /1–10 non-empty/)
  await assert.rejects(tool.execute(args, { signal: AbortSignal.abort(new Error('Stopped')) }), /Stopped/)
})
