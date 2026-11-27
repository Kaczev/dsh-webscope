import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import test from 'node:test'
import { EXECUTABLE, scrapePage } from '../src/firecrawl.js'
import { apply, inject } from '../src/index.js'

const publicUrl = 'https://example.com/'
const page = {
  success: true,
  data: { source: 'local', markdown: '# Example', metadata: { url: publicUrl, statusCode: 200 } },
}

function fakeProcess({ envelope = page, text = JSON.stringify(envelope), exitCode = 0, lossy = false } = {}) {
  const calls = []
  const service = {
    spawn(spec) {
      calls.push(spec)
      return {
        done: Promise.resolve({ exitCode }),
        collected: { stdout: { readFrom: () => ({ text, lossy }) } },
        terminate: () => calls.push('terminate'),
        waitForExit: async () => true,
      }
    },
  }
  return { service, calls }
}

test('uses the bundled CLI with guarded direct networking and a normalized URL', async () => {
  const { service, calls } = fakeProcess()
  const result = await scrapePage(service, 'https://example.com#section', [])
  const [spec, teardown] = calls
  assert.deepEqual(spec.argv, [EXECUTABLE, '--browser', 'never', 'scrape', '--public-only', '--format',
    'markdown', '--timeout', '23000', '--', publicUrl])
  assert.equal(spec.env.FIRECRAWL_CLOUD, 'off')
  assert.equal(spec.env.NO_PROXY, '*')
  for (const name of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY']) {
    assert.ok(Object.hasOwn(spec.env, name))
    assert.equal(spec.env[name], undefined)
  }
  assert.equal(teardown, 'terminate')
  assert.deepEqual(result, { url: publicUrl, statusCode: 200, markdown: '# Example', truncated: false, incomplete: false })
})

test('rejects malformed arguments and cancellation before spawning', async () => {
  const { service, calls } = fakeProcess()
  for (const input of [undefined, 'ftp://example.com', 'https://user:secret@example.com/',
    'https://example.com/\u0000', 'https://example.com\\path', `https://example.com/${'a'.repeat(4096)}`]) {
    await assert.rejects(scrapePage(service, input, []), /HTTP\(S\) URL/)
  }
  const cancelled = AbortSignal.abort(new Error('Cancelled before scrape'))
  await assert.rejects(scrapePage(service, publicUrl, [cancelled]), { message: 'Cancelled before scrape' })
  assert.deepEqual(calls, [])
})

test('maps scraper failures and discards invalid output', async () => {
  const cases = [
    [{ envelope: { success: false, code: 'BLOCKED_TARGET' }, exitCode: 1 }, /Only public HTTP/],
    [{ envelope: { success: false, code: 'SCRAPE_TIMEOUT' }, exitCode: 1 }, /timed out/],
    [{ lossy: true }, /capture limit/],
    [{ text: 'invalid' }, /invalid JSON/],
    [{ exitCode: 7 }, /unexpected result/],
    [{ envelope: { ...page, data: { ...page.data, source: 'cloud' } } }, /unexpected result/],
    [{ envelope: { ...page, data: { ...page.data, blocked: true } } }, /did not serve/],
  ]
  for (const [input, error] of cases) {
    await assert.rejects(scrapePage(fakeProcess(input).service, publicUrl, []), error)
  }
})

test('caps Markdown without splitting a surrogate pair and flags incomplete extraction', async () => {
  const envelope = structuredClone(page)
  envelope.data.markdown = `${'a'.repeat(59_999)}😀`
  envelope.data.warning = 'Upstream warning'
  const { markdown, truncated, incomplete } = await scrapePage(fakeProcess({ envelope }).service, publicUrl, [])
  assert.equal(markdown, 'a'.repeat(59_999))
  assert.equal(truncated, true)
  assert.equal(incomplete, true)
})

test('propagates caller cancellation and waits for cleanup', async () => {
  const caller = new AbortController()
  const steps = []
  const service = {
    spawn({ signal }) {
      const { promise: done, reject } = Promise.withResolvers()
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      return {
        done,
        terminate: () => steps.push('terminate'),
        waitForExit: async () => { steps.push('exited'); return true },
      }
    },
  }
  const pending = scrapePage(service, publicUrl, [caller.signal])
  caller.abort(new Error('Cancelled during scrape'))
  await assert.rejects(pending, { message: 'Cancelled during scrape' })
  assert.deepEqual(steps, ['terminate', 'exited'])
})

const hasNative = process.platform === 'win32' && process.arch === 'x64' && existsSync(EXECUTABLE)

test('registers only the independent fetch tool and gates its prompt section', { skip: !hasNative }, async () => {
  let section
  const definitions = []
  const ctx = {
    effect: (start) => start(),
    tools: {
      register: definition => definitions.push(definition),
      get: (name, scope, toolSet) => scope === 'test' && toolSet === 'enabled'
        ? definitions.find(tool => tool.name === name) : undefined,
    },
    systemPrompt: {
      section: value => { section = value },
      getSectionOrder: key => { assert.equal(key, 'TOOL_WEB_FETCH'); return 2100 },
    },
    subprocess: fakeProcess().service,
  }
  assert.deepEqual(inject, ['tools', 'systemPrompt', 'subprocess'])
  apply(ctx)
  assert.equal(definitions.length, 1)
  const [tool] = definitions
  assert.equal(tool.name, 'webscope_fetch')
  assert.deepEqual(tool.parameters.required, ['url'])
  assert.deepEqual(Object.keys(tool.parameters.properties), ['url'])
  assert.equal(section.name, 'tool:webscope_fetch')
  assert.match(section.text({ scope: 'test', toolSet: 'enabled' }), /Firecrawl Local/)
  assert.equal(section.text({ scope: 'test', toolSet: 'masked' }), '')
  const args = { url: publicUrl }
  const result = await tool.execute(args, { signal: new AbortController().signal })
  const meta = tool.output.presentationMeta(args, result)
  assert.match(tool.output.render(args, result)[0].text, /External web content follows\.\n\n# Example/)
  assert.deepEqual(tool.presentResult(args, { meta }), {
    card: 'web', kind: 'fetch', title: publicUrl, url: publicUrl, statusCode: 200, truncated: false,
  })
  assert.equal(tool.presentResult(args, { isError: true }), undefined)
})
