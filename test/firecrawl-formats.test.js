import assert from 'node:assert/strict'
import test from 'node:test'
import { EXECUTABLE, scrapePage, scrapePageWithLinks } from '../src/firecrawl.js'

const url = 'https://example.com/'
const envelope = {
  success: true,
  data: {
    source: 'local', markdown: '# Main', html: '<main>Page</main>', rawHtml: '<html><body>Page</body></html>',
    links: ['https://example.com/a', 'https://example.com/b'],
    metadata: { url, statusCode: 200 },
  },
}

function fake(envelopeValue = envelope) {
  const calls = []
  const subprocess = {
    spawn(spec) {
      calls.push(spec)
      return {
        done: Promise.resolve({ exitCode: 0 }),
        collected: { stdout: { readFrom: () => ({ text: JSON.stringify(envelopeValue), lossy: false }) } },
        terminate() {}, waitForExit: async () => true,
      }
    },
  }
  return { subprocess, calls }
}

test('keeps the default Markdown request and result shape', async () => {
  const { subprocess, calls } = fake()
  const baseline = await scrapePage(subprocess, url, [])
  assert.deepEqual(baseline, {
    url, statusCode: 200, markdown: '# Main', truncated: false, incomplete: false,
  })
  assert.deepEqual(await scrapePage(subprocess, url, [], undefined, { format: '' }), baseline)
  assert.deepEqual(calls[1].argv, calls[0].argv)
  assert.deepEqual(calls[0].argv, [EXECUTABLE, '--browser', 'auto', 'scrape', '--public-only', '--format',
    'markdown', '--timeout', '23000', '--', url])
})

test('requests and returns HTML and raw HTML, with optional full-page flag', async () => {
  for (const [format, field] of [['html', 'html'], ['rawHtml', 'rawHtml']]) {
    const { subprocess, calls } = fake()
    const result = await scrapePage(subprocess, url, [], undefined, { format, fullPage: true })
    assert.equal(result[field], envelope.data[field])
    assert.ok(calls[0].argv.includes(format))
    assert.ok(calls[0].argv.includes('--full-page'))
  }
})

test('returns links as a structured array and ignores fullPage for links', async () => {
  const { subprocess, calls } = fake()
  const result = await scrapePage(subprocess, url, [], undefined, { format: 'links', fullPage: true })
  assert.deepEqual(result, {
    url, statusCode: 200, links: envelope.data.links, truncated: false, incomplete: false,
  })
  assert.ok(calls[0].argv.includes('links'))
  assert.ok(calls[0].argv.includes('--full-page'))
})

test('bounds returned formats and rejects malformed or invalid format inputs', async () => {
  const huge = { ...envelope, data: { ...envelope.data, html: 'x'.repeat(60_001) } }
  const { subprocess } = fake(huge)
  const clipped = await scrapePage(subprocess, url, [], undefined, { format: 'html' })
  assert.equal(clipped.html.length, 60_000)
  assert.equal(clipped.truncated, true)
  const other = fake()
  await assert.rejects(scrapePage(other.subprocess, url, [], undefined, { format: 'nope' }), /format/)
  await assert.rejects(scrapePage(other.subprocess, url, [], undefined, { fullPage: 'yes' }), /boolean/)
  assert.equal(other.calls.length, 0)
})

test('preserves the crawl helper page shape while requesting links', async () => {
  const { subprocess, calls } = fake()
  const result = await scrapePageWithLinks(subprocess, url, [])
  assert.deepEqual(result, {
    page: { url, statusCode: 200, markdown: '# Main', truncated: false, incomplete: false },
    links: envelope.data.links,
  })
  assert.ok(calls[0].argv.includes('markdown,links'))
})
