import { normalizeUrl } from './firecrawl.js'
import { readPublic } from './public-http.js'

const MAX_URLS = 500
const MAX_CHARS = 60_000
const MAX_SITEMAPS = 12

function unescapeText(text) {
  const names = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
  return text.replace(/&(amp|lt|gt|quot|apos|#\d{1,7}|#x[\da-f]{1,6});/gi, (literal, name) => {
    if (!name.startsWith('#')) return names[name.toLowerCase()]
    const value = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1))
    return value <= 0x10ffff ? String.fromCodePoint(value) : literal
  })
}

function absolute(value, base) {
  if (!value || value.length > 4096 || /[\\\x00-\x1f\x7f]/u.test(value)) return
  try { return normalizeUrl(new URL(value, base).href) } catch { /* Non-HTTP or invalid. */ }
}

function* pageLinks(html, page) {
  let base = page
  let hasBase = false
  const tokens = html.matchAll(/<!--[\s\S]*?(?:-->|$)|<(script|style|textarea|title)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)|<(a|area|base)(?=[\s/>])((?:[^"'<>]|"[^"]*"|'[^']*')*)>/gi)
  for (const [, , tag, attributes] of tokens) {
    if (!tag) continue
    for (const [, key, quoted, single, bare] of attributes.matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      if (key.toLowerCase() !== 'href') continue
      const url = absolute(unescapeText(quoted ?? single ?? bare ?? ''), base)
      if (tag.toLowerCase() === 'base') {
        if (url && !hasBase) { base = url; hasBase = true }
      } else if (url) yield url
      break
    }
  }
}

// A streaming token walk reads direct <loc> children only. No DTD/entity expansion.
function* sitemapLocations(xml) {
  const stack = []
  let location = ''
  let parent
  const tokens = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[([\s\S]*?)(?:\]\]>|$)|<([^<>]*)>|([^<>]+)/g
  for (const [, cdata, tag, text] of xml.matchAll(tokens)) {
    if (cdata !== undefined || text !== undefined) {
      if (parent && location.length <= 4096) location += cdata ?? unescapeText(text)
      continue
    }
    if (!tag || /^[?!]/.test(tag)) continue
    const match = /^\s*(\/?)\s*(?:[\w.-]+:)?([\w.-]+)/.exec(tag)
    if (!match) continue
    const [, close, name] = match
    if (close) {
      if (stack.pop() !== name) return
      if (parent && name === 'loc') {
        yield [parent, location.trim()]
        parent = undefined
      }
      continue
    }
    if (tag.endsWith('/')) continue
    if (stack.length > 64) return
    if (name === 'loc' && stack.length === 2 && (
      (stack[0] === 'urlset' && stack[1] === 'url') || (stack[0] === 'sitemapindex' && stack[1] === 'sitemap')
    )) { parent = stack[1]; location = '' }
    stack.push(name)
  }
}

export async function mapSite(_subprocess, args, signals, browserOptions, read = readPublic) {
  const start = normalizeUrl(args?.url)
  const { search = '' } = args
  if (typeof search !== 'string' || search.length > 200 || /[\x00-\x1f\x7f]/u.test(search)) {
    throw new Error('Search must be at most 200 characters without control characters.')
  }
  const signal = AbortSignal.any([...signals, AbortSignal.timeout(55_000)])
  const readOptions = browserOptions?.proxyUrl ? { signal, proxyUrl: browserOptions.proxyUrl } : { signal }
  const first = await read(start, { ...readOptions, maxBytes: 2_000_000 })
  const { origin } = new URL(first.url)
  const needle = search.trim().toLowerCase()
  const urls = new Set()
  let characters = 0
  let truncated = false
  let full = false
  function add(url) {
    if (!url || new URL(url).origin !== origin || !url.toLowerCase().includes(needle) || urls.has(url)) return
    if (urls.size >= MAX_URLS || characters + url.length + 1 > MAX_CHARS) {
      full = truncated = true
      return
    }
    urls.add(url)
    characters += url.length + 1
  }
  const ok = result => result.statusCode >= 200 && result.statusCode < 300
  let haveSource = ok(first)
  if (haveSource) {
    add(first.url)
    for (const url of pageLinks(first.text, first.url)) {
      add(url)
      if (full) break
    }
  }
  const pending = []
  const scheduled = new Set()
  function schedule(url) {
    if (!url || scheduled.has(url)) return
    if (scheduled.size >= MAX_SITEMAPS) { truncated = true; return }
    scheduled.add(url)
    pending.push(url)
  }
  async function optionalRead(url, maxBytes) {
    try {
      const result = await read(url, { ...readOptions, maxBytes })
      if (ok(result)) return result
      if (![404, 410].includes(result.statusCode)) truncated = true
    } catch {
      signal.throwIfAborted()
      truncated = true
    }
  }
  if (!full) {
    const robots = await optionalRead(`${origin}/robots.txt`, 512_000)
    if (robots) {
      for (const [, value] of robots.text.matchAll(/^[\t ]*Sitemap[\t ]*:[\t ]*([^#\r\n]+)/gim)) {
        schedule(absolute(value.trim(), robots.url))
      }
    }
    schedule(`${origin}/sitemap.xml`)
  }
  while (!full && pending.length) {
    const sitemap = await optionalRead(pending.shift(), 2_000_000)
    if (!sitemap) continue
    for (const [type, value] of sitemapLocations(sitemap.text)) {
      const url = absolute(value, sitemap.url)
      if (type === 'url') { haveSource = true; add(url) }
      else schedule(url)
      if (full) break
    }
  }
  if (!haveSource) throw new Error(`No site map or start page could be read (HTTP ${first.statusCode}).`)
  return { urls: [...urls], truncated }
}
