import { lookup } from 'node:dns/promises'
import { addAbortListener } from 'node:events'
import http from 'node:http'
import https from 'node:https'
import { BlockList, isIP } from 'node:net'
import tls from 'node:tls'
import { gunzipSync } from 'node:zlib'
import { normalizeUrl } from './firecrawl.js'

const reserved = new BlockList()
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.31.196.0', 24], ['192.52.193.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['192.175.48.0', 24], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4],
]) reserved.addSubnet(address, prefix, 'ipv4')
for (const [address, prefix] of [
  ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20], ['2620:4f:8000::', 48],
]) reserved.addSubnet(address, prefix, 'ipv6')
const globalV6 = new BlockList()
globalV6.addSubnet('2000::', 3, 'ipv6')

function publicAddress(address) {
  if (isIP(address) === 4) return !reserved.check(address, 'ipv4')
  return isIP(address) === 6 && globalV6.check(address, 'ipv6') && !reserved.check(address, 'ipv6')
}

const blocked = () => new Error('Webscope only allows public HTTP(S) targets.')

async function publicRecords(hostname, resolve) {
  const records = await resolve(hostname, { all: true, verbatim: true })
  if (!records.length || !records.every(({ address, family }) => isIP(address) === family && publicAddress(address))) throw blocked()
  return records
}

// This is the direct socket's DNS lookup: it returns only the validated snapshot.
export function guardedLookup(resolve = lookup) {
  return (hostname, options, callback) => {
    publicRecords(hostname, resolve).then(records => {
      const candidates = records.filter(record => !options.family || record.family === options.family)
      if (!candidates.length) throw blocked()
      if (options.all) callback(null, candidates)
      else callback(null, candidates[0].address, candidates[0].family)
    }).catch(callback)
  }
}

function parseProxy(value) {
  if (value === '') return
  const match = typeof value === 'string' && /^http:\/\/(127\.0\.0\.1|\[::1\]):([1-9][0-9]{0,4})$/.exec(value)
  if (!match || match[0] !== value || Number(match[2]) > 65535) throw new Error('Webscope requires an unauthenticated loopback HTTP proxy with an explicit port.')
  return { hostname: match[1] === '[::1]' ? '::1' : match[1], port: Number(match[2]) }
}

async function resolveTarget(host, resolve, signal) {
  signal?.throwIfAborted()
  if (isIP(host)) return host // The literal already passed readPublic's target guard.
  let abort
  try {
    const records = publicRecords(host, resolve)
    const candidates = signal ? await Promise.race([records, new Promise((_, reject) => {
      abort = addAbortListener(signal, () => reject(signal.reason))
    })]) : await records
    signal?.throwIfAborted()
    // CONNECT needs an unscoped numeric authority, not a local interface identifier.
    if (candidates.some(({ address }) => address.includes('%'))) throw blocked()
    return candidates[0].address
  } finally {
    abort?.[Symbol.dispose]()
  }
}

function connectProxy(proxy, authority, signal) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      ...proxy, method: 'CONNECT', path: authority, signal, agent: false, maxHeaderSize: 32_768,
      headers: { Host: authority, Connection: 'keep-alive' },
    })
    req.once('error', reject)
    req.once('close', () => reject(new Error('Webscope proxy closed before accepting CONNECT.')))
    req.once('connect', (response, socket, head) => {
      if (response.statusCode !== 200 || head.length || signal?.aborted) {
        socket.destroy()
        reject(signal?.aborted ? signal.reason : new Error(`Webscope proxy did not establish a tunnel (HTTP ${response.statusCode}).`))
        return
      }
      // CONNECT hands off the raw socket before the origin request owns it.
      socket.on('error', () => {})
      resolve(socket)
    })
    req.end()
  })
}

async function proxyRequest(url, { signal, maxBytes }, proxy, resolve) {
  const secure = url.protocol === 'https:'
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const ip = await resolveTarget(host, resolve, signal)
  const authority = `${isIP(ip) === 6 ? `[${ip}]` : ip}:${url.port || (secure ? 443 : 80)}`
  signal?.throwIfAborted()
  const socket = await connectProxy(proxy, authority, signal)
  const transport = secure ? https : http
  const agent = new transport.Agent()
  agent.createConnection = () => secure ? tls.connect({
    socket, host, servername: isIP(host) ? undefined : host, rejectUnauthorized: true,
  }) : socket
  try {
    signal?.throwIfAborted()
    // Pass the original URL so Host stays unchanged; neither HTTP nor HTTPS has a direct fallback.
    return await request(url, { signal, maxBytes, agent })
  } finally {
    agent.destroy()
    socket.destroy()
  }
}

function request(url, { signal, maxBytes, agent = false }) {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === 'https:' ? https : http
    const req = transport.get(url, {
      agent, signal, lookup: guardedLookup(), maxHeaderSize: 32_768,
      headers: { 'User-Agent': 'Webscope/1.0', 'Accept-Encoding': 'identity' },
    }, async response => {
      const { headers, statusCode } = response
      try {
        if (statusCode < 200 || statusCode >= 300) {
          resolve({ headers, statusCode, text: '' })
          return
        }
        const chunks = []
        let bytes = 0
        for await (const chunk of response) {
          bytes += chunk.length
          if (bytes > maxBytes) throw new Error('Webscope response exceeded the byte limit.')
          chunks.push(chunk)
        }
        let data = Buffer.concat(chunks)
        if (headers['content-encoding'] === 'gzip' || (data[0] === 0x1f && data[1] === 0x8b)) {
          data = gunzipSync(data, { maxOutputLength: maxBytes })
        } else if (headers['content-encoding'] && headers['content-encoding'] !== 'identity') {
          throw new Error('Webscope received an unsupported content encoding.')
        }
        resolve({ headers, statusCode, text: data.toString('utf8') })
      } catch (error) { reject(error) }
      finally { response.destroy() }
    })
    req.once('error', reject)
  })
}

export function publicTarget(input) {
  const url = new URL(normalizeUrl(input))
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '')
  const restricted = /(?:^|\.)(?:localhost|local|internal|home\.arpa|onion)$/i.test(host)
  if (isIP(host) ? !publicAddress(host) : !host.includes('.') || restricted) throw blocked()
  return url
}

export async function readPublic(input, { signal, maxBytes = 2_000_000, allowUrl = () => true, proxyUrl = '', resolve = lookup } = {}, get = request) {
  const proxy = parseProxy(proxyUrl)
  const route = proxy && get === request ? (url, options) => proxyRequest(url, options, proxy, resolve) : get
  let target = input
  for (let redirects = 0; redirects <= 5; redirects++) {
    signal?.throwIfAborted()
    const url = publicTarget(target)
    if (!allowUrl(url)) throw blocked()
    const result = await route(url, { signal, maxBytes })
    if (![301, 302, 303, 307, 308].includes(result.statusCode) || !result.headers.location) {
      return { ...result, url: url.href }
    }
    target = new URL(result.headers.location, url).href
  }
  throw new Error('Webscope exceeded its redirect limit.')
}
