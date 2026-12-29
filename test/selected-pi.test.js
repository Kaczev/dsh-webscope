import { hostTest } from '../scripts/test-host.mjs'

hostTest('selected pi-ai uses the installed credential scope for saved keys', async function (host) {
  const assert = host('node:assert/strict')
  const { createRequire } = host('node:module')
  const { pathToFileURL } = host('node:url')
  const { resolveSelectedApi } = await import('./src/selected-api.js')
  const { createWebBackends } = await import('./src/web-backends.js')
  const anchor = host('node:path').join(process.env.DSH_INSTALL_DIR, 'package.json')
  const name = '@deepseek-ai/dsh-llm-pi-ai'
  const owner = createRequire(host.resolve(name))
  const { credentialKeyScope, credentialKeyId } = await import(pathToFileURL(owner.resolve('@deepseek-ai/dsh-credentials')).href)
  const model = 'fixture', id = 'test-pi'
  let provider = 'example-pi'
  const profile = { api: 'openai-responses', baseURL: 'https://example.invalid/v1', models: [{ id: model }] }
  let record = { kind: 'api-key', key: 'sk-offline-test' }
  const reads = [], posts = []
  const credentials = {
    async readRecord(key) {
      reads.push([credentialKeyScope(key), credentialKeyId(key)])
      return record
    },
    async resolve() { return undefined },
  }
  const ownerCtx = {
    get: key => key === 'credentials' ? credentials : undefined,
    waterfall: (_event, _request, _headers, next) => next(),
  }
  const entry = {
    options: { name, id }, parent: { tree: { ctx: { baseUrl: anchor } } },
    moduleNamespace: await import(pathToFileURL(host.resolve(name)).href),
    fiber: { state: 2, ctx: ownerCtx, effectiveConfig: { providers: { get: () => ({ [provider]: profile }) } } },
  }
  const services = {
    loader: { entries: () => [entry] },
    llm: { listProviders: () => [{ id: provider }], listConfigurableProviders: () => [{ provider, settingsNs: id, settingsPath: ['providers', provider] }] },
  }
  const ctx = { get: key => services[key] }
  const exec = { signal: new AbortController().signal, agent: { session: { requestContext: () => ({ provider, model }) } } }
  globalThis.fetch = async (url, init) => {
    posts.push({ url, init })
    return Response.json({ status: 'completed', output: [
      { type: 'web_search_call', status: 'completed', action: { type: 'search', sources: [{ url: 'https://source.invalid/' }] } },
      { type: 'message', content: [{ type: 'output_text', text: 'fixture result' }] },
    ] })
  }
  const api = createWebBackends(ctx, { searchMode: 'auto' }, assert.fail)
  const [result] = await api.search(['alpha', 'beta'], exec, exec.signal)
  assert.equal(result.content, 'fixture result')
  assert.equal(posts.length, 1)
  assert.equal(posts[0].url, `${profile.baseURL}/responses`)
  assert.equal(posts[0].init.headers.authorization, `Bearer ${record.key}`)
  assert.equal(JSON.parse(posts[0].init.body).model, model)
  assert.deepEqual(reads, [['llm-pi-ai', provider]])

  for (const [id, api, header] of [['openai', 'openai-responses', 'authorization'], ['anthropic', 'anthropic-messages', 'x-api-key']]) {
    provider = id
    profile.api = api
    const route = await resolveSelectedApi(ctx, exec, 'fetch')
    assert.equal(route.headers[header], id === 'openai' ? `Bearer ${record.key}` : record.key)
    assert.deepEqual(reads.at(-1), ['llm-pi-ai', id])
  }
  provider = 'example-pi'
  record = { kind: 'grant', payload: {} }
  await assert.rejects(resolveSelectedApi(ctx, exec, 'fetch'), /standard API key/)
  record = undefined
  await assert.rejects(resolveSelectedApi(ctx, exec, 'search'), /no usable API authentication/)
  provider = 'not_a_record_id'
  await assert.rejects(resolveSelectedApi(ctx, exec, 'search'), /no usable API authentication/)
  assert.equal(reads.length, 5)
  assert.equal(posts.length, 1)
})
