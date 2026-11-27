import assert from 'node:assert/strict'
import test from 'node:test'
import { mapSite } from '../src/map.js'
import { guardedLookup, readPublic } from '../src/public-http.js'

const site = 'https://docs.example.org'
const start = `${site}/docs/`
const ok = (text, url) => ({ url, text, headers: {}, statusCode: 200 })

function fixture(resources) {
  const calls = []
  const read = async url => {
    calls.push(url)
    return resources.has(url) ? ok(resources.get(url), url) : { url, statusCode: 404, headers: {}, text: '' }
  }
  return { calls, read }
}

test('discovers filtered URLs from start page, robots, conventional map, and nested index', async () => {
  const shared = 'https://cdn.example.com/entries.xml'
  const { read, calls } = fixture(new Map([
    [start, '<base href="/ref/"><a data-text="href=wrong" HREF="Guide?a=x&amp;b=y#top">a</a><a href="https://other.example.org/guide">offsite</a><script>"<a href=/guide-bogus>"</script>'],
    [`${site}/robots.txt`, `User-agent: *\nSITEMAP: ${site}/root.xml # comment`],
    [`${site}/root.xml`, `<sitemapindex><sitemap><loc>${shared}</loc></sitemap><sitemap><loc>${site}/root.xml</loc></sitemap></sitemapindex>`],
    [`${site}/sitemap.xml`, `<urlset><url><loc>${site}/guide-main</loc><image:image><image:loc>${site}/guide-image</image:loc></image:image></url></urlset>`],
    [shared, `<sm:urlset><sm:url><sm:loc><![CDATA[${site}/guide-next]]></sm:loc></sm:url><sm:url><sm:loc>${site}/guide-main</sm:loc></sm:url></sm:urlset>`],
  ]))
  assert.deepEqual(await mapSite(null, { url: start, search: 'GuIdE' }, [], {}, read), {
    urls: [`${site}/ref/Guide?a=x&b=y`, `${site}/guide-main`, `${site}/guide-next`], truncated: false,
  })
  assert.equal(calls.filter(url => url === `${site}/root.xml`).length, 1)
})

test('rejects private targets and private redirects before making any connection to them', async () => {
  for (const target of ['http://127.0.0.1/', 'http://[::ffff:7f00:1]/', 'http://[::1]/', 'http://metadata.internal/']) {
    await assert.rejects(readPublic(target), /public HTTP/)
    let calls = 0
    await assert.rejects(readPublic(start, {}, async () => {
      calls++
      return { statusCode: 302, headers: { location: target } }
    }), /public HTTP/)
    assert.equal(calls, 1)
  }
})

test('guarded socket lookup validates and pins the actual address set', async () => {
  const records = [{ address: '1.1.1.1', family: 4 }, { address: '2606:4700:4700::1111', family: 6 }]
  const lookup = (answers, options) => new Promise((resolve, reject) => guardedLookup(async () => answers)(
    'docs.example.org', options, (error, address) => error ? reject(error) : resolve(address),
  ))
  assert.deepEqual(await lookup(records, { all: true }), records)
  assert.equal(await lookup(records, { family: 6 }), records[1].address)
  for (const address of ['172.16.0.1', '169.254.169.254', '223.0.0.1.invalid', '100.64.1.1', 'fd00::1', '2001:db8::1', '2002::1', '64:ff9b::1']) {
    await assert.rejects(lookup([...records, { address, family: address.includes(':') ? 6 : 4 }], { all: true }), /public HTTP/)
  }
})

test('caps returned URL count, total URL text and sitemap requests', async () => {
  for (const padding of [0, 2000]) {
    const html = Array.from({ length: 700 }, (_, i) => `<a href="/${i}${'x'.repeat(padding)}">`).join('')
    const { read, calls } = fixture(new Map([[start, html]]))
    const result = await mapSite(null, { url: start }, [], {}, read)
    assert.equal(result.truncated, true)
    assert.ok(result.urls.join('\n').length <= 60_000)
    assert.ok(result.urls.length <= 500)
    assert.equal(calls.length, 1)
  }
  const robots = Array.from({ length: 50 }, (_, i) => `Sitemap: ${site}/${i}.xml`).join('\n')
  const { calls, read } = fixture(new Map([[start, ''], [`${site}/robots.txt`, robots]]))
  assert.equal((await mapSite(null, { url: start }, [], {}, read)).truncated, true)
  assert.equal(calls.length, 14)
})

test('optional sitemap failures retain page results and indicate partial discovery', async () => {
  const read = async url => url === start ? ok('', url) : Promise.reject(new Error('connection refused'))
  assert.deepEqual(await mapSite(null, { url: start }, [], {}, read), { urls: [start], truncated: true })
  await assert.rejects(mapSite(null, { url: start, search: 'x'.repeat(201) }, [], {}, read), /Search/)
})
