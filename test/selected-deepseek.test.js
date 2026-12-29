import { hostTest } from '../scripts/test-host.mjs'

hostTest('selected DeepSeek binds search and fetch to the connected account or API key', async function (host) {
  const assert = host('node:assert/strict')
  const { Context } = host('@deepseek-ai/cordis')
  const { DeepSeekAuth } = host('@deepseek-ai/dsh-deepseek-auth')
  const { resolveSelectedApi } = await import('./src/selected-api.js')
  const { createWebBackends } = await import('./src/web-backends.js')
  const owner = new Context()
  const auth = new DeepSeekAuth(owner)
  const revoked = new AbortController()
  const reads = [], posts = [], attempts = []
  let status = 200, rejected = 0, signedIn = true
  owner.provide('credentials', { resolve: async ref => { reads.push(ref); return { value: 'fixture-key' } } })
  owner.provide('deepseekAccount', { resolveRequestCredential: async endpoint => {
    reads.push(endpoint)
    if (signedIn) return {
      headers: { 'x-dsh-auth-token': 'fixture-token', 'x-client': 'test' }, revoked: revoked.signal,
      reject: async () => { rejected++ },
    }
  } })
  globalThis.fetch = async (url, init) => {
    posts.push({ url, ...init, body: JSON.parse(init.body) })
    return Response.json({ results: [{ url: 'https://example.org/' }], content: 'fixture page' }, { status })
  }
  const exec = { signal: new AbortController().signal, agent: { session: { requestContext: () => ({ provider, model: 'fixture' }) } } }
  let provider, entry, baseURL = 'https://api.deepseek.com/anthropic'
  const services = {
    loader: { entries: () => [entry] },
    llm: { listProviders: () => [{ id: provider }], listConfigurableProviders: () => [{ provider, settingsNs: 'test', settingsPath: [] }] },
  }
  const ctx = { get: key => services[key], logger: () => ({ info: (_, attempt) => attempts.push(attempt.mode) }) }
  const api = createWebBackends(ctx, { searchMode: 'auto', fetchMode: 'selected' }, assert.fail)
  const page = 'https://example.org/'
  for (const kind of ['api-key', 'account']) {
    provider = kind === 'api-key' ? 'deepseek-official' : 'deepseek-account'
    const name = `@deepseek-ai/dsh-llm-deepseek-${kind}`
    entry = { options: { id: 'test', name }, moduleNamespace: host(name), fiber: { state: 2, ctx: owner } }
    auth.connect(kind, provider, () => ({ baseURL, reference: 'FIXTURE_KEY' }))
    const [result] = await api.search(['alpha'], exec, exec.signal)
    assert.equal(result.sources[0].url, page)
    assert.equal((await api.fetch({ url: page }, exec, exec.signal)).markdown, 'fixture page')
    assert.deepEqual(attempts.splice(0), ['selected', 'selected'])
    assert.equal(posts.length, 2)
    for (const [i, post] of posts.splice(0).entries()) {
      assert.equal(post.url, 'https://api.deepseek.com/v1/tools/' + (i ? 'fetch' : 'search'))
      assert.equal(post.redirect, 'error')
      assert.equal(post.method, 'POST')
      assert.deepEqual(post.body, i ? { url: page } : { query: 'alpha', count: 5 })
      assert.equal(reads.shift(), kind === 'account' ? post.url : 'FIXTURE_KEY')
      assert.equal(post.headers.authorization, kind === 'api-key' ? 'Bearer fixture-key' : undefined)
      assert.equal(post.headers['x-client'], kind === 'account' ? 'test' : undefined)
    }
    baseURL = 'https://different.invalid/anthropic'
    await assert.rejects(resolveSelectedApi(ctx, exec, 'fetch'), /official|credential/)
    assert.equal(reads.length, 0)
    baseURL = 'https://api.deepseek.com/anthropic'
  }
  signedIn = false
  await assert.rejects(resolveSelectedApi(ctx, exec, 'search'), /account/)
  assert.deepEqual(reads.splice(0), ['https://api.deepseek.com/v1/tools/search'])
  signedIn = true
  status = 401
  await assert.rejects(api.fetch({ url: page }, exec, exec.signal), /HTTP 401/)
  assert.equal(rejected, 1)
  revoked.abort()
  await assert.rejects(api.fetch({ url: page }, exec, exec.signal), /revoked/)
  assert.equal(posts.length, 1)
})
