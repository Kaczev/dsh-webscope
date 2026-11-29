import assert from 'node:assert/strict'
import { once } from 'node:events'
import http from 'node:http'
import test from 'node:test'
import tls from 'node:tls'
import { createCrawler } from '../src/crawl.js'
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

async function loopbackProxy(t, onConnect) {
  const sockets = new Set()
  const server = http.createServer()
  server.on('connect', onConnect)
  server.on('connection', socket => {
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
  })
  t.after(() => {
    for (const socket of sockets) socket.destroy()
    return new Promise(resolve => server.close(resolve))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return `http://127.0.0.1:${server.address().port}`
}

const connected = 'HTTP/1.1 200 Connection Established\r\n\r\n'
const publicV4 = { address: '1.1.1.1', family: 4 }
const publicV6 = { address: '2606:4700:4700::1111', family: 6 }

test('CONNECT pins a numeric destination for every redirect and keeps the original HTTP host', { timeout: 5000 }, async t => {
  const authorities = [], origins = [], lookups = []
  const origin = http.createServer((request, response) => {
    origins.push([request.method, request.url, request.headers.host])
    if (origins.length === 1) {
      response.writeHead(302, { Location: 'http://next.example.org:8081/final' }).end()
    } else response.end('proxied')
  })
  const proxyUrl = await loopbackProxy(t, (request, socket) => {
    authorities.push([request.url, request.headers.host])
    socket.write(connected)
    origin.emit('connection', socket)
  })
  const resolve = async (hostname, options) => {
    lookups.push(hostname)
    assert.deepEqual(options, { all: true, verbatim: true })
    return [hostname === 'docs.example.org' ? publicV4 : publicV6]
  }
  const result = await readPublic('http://docs.example.org/guide?q=one', { proxyUrl, resolve })
  assert.equal(result.url, 'http://next.example.org:8081/final')
  assert.equal(result.text, 'proxied')
  assert.deepEqual(lookups, ['docs.example.org', 'next.example.org'])
  assert.deepEqual(authorities, [['1.1.1.1:80', '1.1.1.1:80'], ['[2606:4700:4700::1111]:8081', '[2606:4700:4700::1111]:8081']])
  assert.deepEqual(origins, [['GET', '/guide?q=one', 'docs.example.org'], ['GET', '/final', 'next.example.org:8081']])
})

test('rejects blocked literals and every DNS answer of a redirected host before making a tunnel', { timeout: 5000 }, async t => {
  let tunnels = 0
  const origin = http.createServer((_request, response) => {
    response.writeHead(302, { Location: 'http://private.example.org/' }).end()
  })
  const proxyUrl = await loopbackProxy(t, (_request, socket) => {
    tunnels++
    socket.write(connected)
    origin.emit('connection', socket)
  })
  const resolve = async hostname => hostname === 'private.example.org'
    ? [publicV4, { address: '127.0.0.1', family: 4 }] : [publicV4]
  for (const url of ['http://127.0.0.1/', 'http://[::ffff:7f00:1]/', 'http://private.example.org/']) {
    await assert.rejects(readPublic(url, { proxyUrl, resolve }), /public HTTP/)
  }
  await assert.rejects(readPublic(start, { proxyUrl, resolve: async () => [{
    ...publicV6, address: `${publicV6.address}%2`,
  }] }), /public HTTP/)
  assert.equal(tunnels, 0)
  await assert.rejects(readPublic('http://docs.example.org/', { proxyUrl, resolve }), /public HTTP/)
  assert.equal(tunnels, 1)
})

test('HTTPS keeps the origin TLS identity, requires certificates, and does not retry direct', { timeout: 5000 }, async t => {
  let sni, authority
  const server = tls.createServer({ SNICallback(name, callback) {
    sni = name
    callback(new Error('test TLS origin has no certificate'))
  } })
  const connect = tls.connect
  const observed = t.mock.method(tls, 'connect', options => connect(options))
  const proxyUrl = await loopbackProxy(t, (request, socket) => {
    authority = request.url
    socket.write(connected)
    server.emit('connection', socket)
  })
  await assert.rejects(readPublic('https://docs.example.org:8443/', { proxyUrl, resolve: async () => [publicV4] }))
  assert.equal(authority, '1.1.1.1:8443')
  assert.equal(sni, 'docs.example.org')
  assert.equal(observed.mock.callCount(), 1)
  const [{ host, servername, rejectUnauthorized }] = observed.mock.calls[0].arguments
  assert.deepEqual({ host, servername, rejectUnauthorized }, {
    host: 'docs.example.org', servername: 'docs.example.org', rejectUnauthorized: true,
  })
})

test('proxy refusal fails closed and cancellation closes a stalled CONNECT', { timeout: 5000 }, async t => {
  const refused = await loopbackProxy(t, (_request, socket) => {
    socket.end('HTTP/1.1 407 Proxy Authentication Required\r\nContent-Length: 0\r\n\r\n')
  })
  await assert.rejects(readPublic('http://1.1.1.1/', { proxyUrl: refused }), /HTTP 407/)
  let received, closed
  const seen = new Promise(resolve => { received = resolve })
  const connectedSocketClosed = new Promise(resolve => { closed = resolve })
  const proxyUrl = await loopbackProxy(t, (_request, socket) => {
    socket.once('end', () => socket.end())
    socket.once('close', closed)
    socket.resume()
    received()
  })
  const controller = new AbortController()
  const result = readPublic('http://1.1.1.1/', { proxyUrl, signal: controller.signal })
  const rejected = assert.rejects(result, { name: 'AbortError' })
  await seen
  controller.abort()
  await rejected
  await connectedSocketClosed
})

test('cancellation also closes an established tunnel with a stalled response', { timeout: 5000 }, async t => {
  let received, closed
  const seen = new Promise(resolve => { received = resolve })
  const tunnelClosed = new Promise(resolve => { closed = resolve })
  const origin = http.createServer(() => received())
  const proxyUrl = await loopbackProxy(t, (_request, socket) => {
    socket.once('close', closed)
    socket.write(connected)
    origin.emit('connection', socket)
  })
  const controller = new AbortController()
  const result = readPublic('http://1.1.1.1/', { proxyUrl, signal: controller.signal })
  const rejected = assert.rejects(result, { name: 'AbortError' })
  await seen
  controller.abort()
  await rejected
  await tunnelClosed
})

test('proxy DNS wait is abortable and noncanonical proxy URLs fail closed', async () => {
  for (const proxyUrl of ['http://localhost:80', 'https://127.0.0.1:80', 'http://127.0.0.1', 'http://127.0.0.1:65536',
    'http://127.0.0.2:8080', 'http://127.0.0.1:080', 'http://[::1]:80/', 'http://user@127.0.0.1:80', 'http://127.0.0.1:80\n']) {
    await assert.rejects(readPublic('http://1.1.1.1/', { proxyUrl }), /loopback HTTP proxy/)
  }
  const controller = new AbortController()
  const signal = controller.signal
  const result = readPublic(start, { proxyUrl: 'http://[::1]:80', signal, resolve: () => new Promise(() => {}) })
  controller.abort(new Error('cancel the DNS wait'))
  await assert.rejects(result, /cancel the DNS wait/)
})

test('forwards the browser proxy to map reads and crawl robots without replacing injected readers', async () => {
  const proxyUrl = 'http://127.0.0.1:8080'
  const reads = []
  const read = async (url, options) => {
    reads.push([url, options.proxyUrl])
    return ok(url.endsWith('/robots.txt') ? 'User-agent: *\nDisallow: /' : '', url)
  }
  await mapSite(null, { url: start }, [], { proxyUrl }, read)
  const result = await createCrawler({ read })(null, { url: start }, [], { proxyUrl }, 'test')
  assert.equal(result.robotsBlocked, 1)
  assert.deepEqual(reads, [start, `${site}/robots.txt`, `${site}/sitemap.xml`, `${site}/robots.txt`].map(url => [url, proxyUrl]))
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
