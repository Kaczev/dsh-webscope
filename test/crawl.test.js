import assert from 'node:assert/strict'
import test from 'node:test'
import { createCrawler } from '../src/crawl.js'

const root = 'https://example.com/docs/'
const urls = Array.from({ length: 14 }, (_, index) => `${root}${index}`)

function fixture({ content, robots = '', status = 200, onSpawn, start = root } = {}) {
  const calls = [], reads = []
  const crawl = createCrawler({ read: async url => {
    reads.push(url)
    return { text: robots, statusCode: status }
  } })
  const service = { spawn(spec) {
    const url = spec.argv.at(-1)
    assert.ok(spec.argv.includes('--public-only'))
    assert.ok(spec.argv.includes('markdown,links'))
    assert.equal(spec.env.FIRECRAWL_CLOUD, 'off')
    calls.push(url)
    const data = { source: 'local', metadata: { url, statusCode: 200 }, markdown: url, links: url === start ? urls : [], ...content?.(url) }
    const done = onSpawn?.(spec) || Promise.resolve({ exitCode: 0 })
    return { done, terminate() {}, waitForExit: async () => true,
      collected: { stdout: { readFrom: () => ({ text: JSON.stringify({ success: true, data }) }) } } }
  } }
  return { run: (args, session = 'one', signals = [], options = {}) => crawl(service, args, signals, options, session), calls, reads }
}

test('fetches only requested batches, rotates isolated cursors and stops at 10 by default', async () => {
  const { run, calls, reads } = fixture()
  const first = await run({ url: root, cursor: '' })
  assert.deepEqual(calls, [root, ...urls.slice(0, 4)])
  assert.equal(first.pages.length, 5)
  await assert.rejects(run({ cursor: first.nextCursor }, 'other'), /Unknown or expired/)
  await assert.rejects(run({ cursor: first.nextCursor, limit: 15 }), /cursor alone/)
  await assert.rejects(run({ cursor: first.nextCursor, include: ['.*'] }), /cursor alone/)
  const last = await run({ cursor: first.nextCursor, url: '' })
  assert.deepEqual(last.pages.map(p => p.url), urls.slice(4, 9))
  assert.equal(last.nextCursor, null)
  assert.deepEqual(reads, ['https://example.com/robots.txt'])
  await assert.rejects(run({ cursor: first.nextCursor }), /expired/)
  assert.equal(new Set(calls).size, 10)
})

test('discovers later links and handles cycles, fragments, directory boundaries and redirect aliases', async () => {
  const start = root + 'index.html'
  const { run, calls } = fixture({ start, content: url => url === start ? { links: [urls[0], urls[0] + '#one',
    'https://example.com/docs-extra/a', 'https://evil.example/docs/0', 'https://example.com:8443/docs/1', root + 'logo.png'] }
    : url === urls[0] ? { links: [urls[1], urls[2], start, urls[3]] }
      : url === urls[1] ? { metadata: { url: urls[2], statusCode: 200 } }
        : url === urls[3] ? { metadata: { url: 'https://other.example/', statusCode: 200 } } : {} })
  const first = await run({ url: start })
  const last = first.nextCursor && await run({ cursor: first.nextCursor })
  assert.deepEqual([...first.pages, ...(last?.pages || [])].map(p => p.url), [start, urls[0], urls[2]])
  assert.equal(first.errors + (last?.errors || 0), 1)
  assert.deepEqual(calls, [start, urls[0], urls[1], urls[3]])
})

test('enforces robots before reading queued URLs and fails closed on robots server errors', async () => {
  const { run, calls } = fixture({ robots: 'User-agent: FirecrawlLocal\nDisallow: /docs/0\n' })
  const first = await run({ url: root, limit: 2 })
  assert.deepEqual(calls, [root, urls[1]])
  assert.equal(first.robotsBlocked, 1)
  assert.equal(first.nextCursor, null)
  const { run: failed, calls: noCalls } = fixture({ status: 503 })
  await assert.rejects(failed({ url: root }), /robots.txt/)
  assert.deepEqual(noCalls, [])
})

test('bounds batch and per-page text without cutting surrogate pairs', async () => {
  const { run } = fixture({ content: () => ({ markdown: '😀'.repeat(40_000) }) })
  const batch = await run({ url: root })
  assert.equal(batch.pages.length, 2)
  for (const page of batch.pages) {
    assert.equal(page.markdown.length, 60_000)
    assert.equal(page.truncated, true)
  }
  assert.ok(batch.nextCursor)
})

test('locks busy cursors and rolls back a cancelled continuation', async () => {
  let block = false
  const { run } = fixture({ onSpawn: ({ signal }) => block && new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  }) })
  const { nextCursor: cursor } = await run({ url: root })
  block = true
  const controller = new AbortController()
  const attempt = run({ cursor }, 'one', [controller.signal])
  await assert.rejects(run({ cursor }), /already in use/)
  controller.abort(new Error('stop'))
  await assert.rejects(attempt, /stop/)
  block = false
  assert.deepEqual((await run({ cursor })).pages.map(page => page.url), urls.slice(4, 9))
})

test('applies maxDepth, entireDomain, include and exclude on discovered paths', async () => {
  const start = root + 'index.html'
  const firstLevel = root + 'guide/one'
  const secondLevel = root + 'guide/two'
  const outside = 'https://example.com/blog/post'
  const { run, calls } = fixture({ start, content: url => {
    if (url === start) return { links: [firstLevel, outside] }
    if (url === firstLevel) return { links: [secondLevel] }
    return {}
  } })
  const result = await run({ url: start, limit: 10, maxDepth: 1, entireDomain: true, include: ['^/docs/guide/'], exclude: ['/two$'] })
  assert.deepEqual(result.pages.map(page => page.url), [start, firstLevel])
  assert.deepEqual(calls, [start, firstLevel])

  const all = fixture({ start, content: url => url === start ? { links: [outside] } : {} })
  const domain = await all.run({ url: start, entireDomain: true })
  assert.deepEqual(domain.pages.map(page => page.url), [start, outside])
})

test('validates browser rendering, inputs, limits and pre-cancellation', async () => {
  const { run, calls } = fixture()
  for (const limit of [null, 0, '10', 101, 1.25]) await assert.rejects(run({ url: root, limit }), /limit/)
  for (const maxDepth of [-1, 1.25, '1']) await assert.rejects(run({ url: root, maxDepth }), /maxDepth/)
  await assert.rejects(run({ url: root, include: ['['] }), /regular expression/)
  await assert.rejects(run({ url: root, exclude: 'x' }), /array/)
  await assert.rejects(run({ url: root }, ''), /session ID/)
  await assert.rejects(run({ url: 'file:///a' }), /HTTP/)
  await assert.rejects(run({ url: root }, 'one', [AbortSignal.abort(new Error('stop'))]), /stop/)
  assert.equal(calls.length, 0)
  await assert.rejects(run({ url: root }, 'one', [], { browserMode: 'always' }), /Chromium browser/)
})
