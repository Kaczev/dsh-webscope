import { lookup } from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import { BlockList, isIP } from 'node:net'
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

// This is the socket's DNS lookup: it returns only the validated snapshot. Node keeps
// the original hostname for the Host header, TLS SNI and certificate verification.
export function guardedLookup(resolve = lookup) {
  return (hostname, options, callback) => {
    resolve(hostname, { all: true, verbatim: true }).then(records => {
      if (!records.length || !records.every(({ address, family }) => isIP(address) === family && publicAddress(address))) throw blocked()
      const candidates = records.filter(record => !options.family || record.family === options.family)
      if (!candidates.length) throw blocked()
      if (options.all) callback(null, candidates)
      else callback(null, candidates[0].address, candidates[0].family)
    }).catch(callback)
  }
}

function request(url, { signal, maxBytes }) {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === 'https:' ? https : http
    const req = transport.get(url, {
      agent: false, signal, lookup: guardedLookup(), maxHeaderSize: 32_768,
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

export async function readPublic(input, { signal, maxBytes = 2_000_000, allowUrl = () => true } = {}, get = request) {
  let url = new URL(normalizeUrl(input))
  for (let redirects = 0; redirects <= 5; redirects++) {
    signal?.throwIfAborted()
    const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '')
    const restricted = /(?:^|\.)(?:localhost|local|internal|home\.arpa|onion)$/i.test(host)
    if (!allowUrl(url) || (isIP(host) ? !publicAddress(host) : !host.includes('.') || restricted)) throw blocked()
    const result = await get(url, { signal, maxBytes })
    if (![301, 302, 303, 307, 308].includes(result.statusCode) || !result.headers.location) {
      return { ...result, url: url.href }
    }
    url = new URL(normalizeUrl(new URL(result.headers.location, url).href))
  }
  throw new Error('Webscope exceeded its redirect limit.')
}
