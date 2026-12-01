import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import robotsParser from 'robots-parser'
import { RE2JS } from 're2js'
import { normalizeUrl, scrapePageWithLinks } from './firecrawl.js'
import { readPublic } from './public-http.js'

const BATCH_SIZE = 5
const BATCH_TEXT = 120_000
const TTL = 30 * 60_000
const MAX_STATES = 64
const MAX_DISCOVERED = 1_000
const MAX_PATTERNS = 32
const MAX_PATTERN_LENGTH = 500
const SKIP_ASSET = /\.(?:png|jpe?g|gif|webp|svg|ico|bmp|tiff?|avif|css|m?js|map|woff2?|[ot]tf|eot|mp[34]|m4a|mov|avi|webm|wav|ogg|zip|gz|tar|tgz|bz2|7z|rar|dmg|exe|msi|pkg|deb|rpm|apk|iso|bin|pdf|docx?|xlsx?|pptx?|csv|epub)$/i

function patterns(value, name) {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > MAX_PATTERNS) {
    throw new Error(`${name} must be an array of at most ${MAX_PATTERNS} regular expressions.`)
  }
  return value.map(source => {
    if (typeof source !== 'string' || source.length > MAX_PATTERN_LENGTH || /[\u0000-\u001f\u007f]/u.test(source)) {
      throw new Error(`${name} patterns must be strings of at most ${MAX_PATTERN_LENGTH} characters without control characters.`)
    }
    try { return RE2JS.compile(source) } catch (error) {
      throw new Error(`${name} contains an invalid regular expression.`, { cause: error })
    }
  })
}

function newState(args) {
  const { url: input, limit = 10, maxDepth, entireDomain = false } = args ?? {}
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error('Crawl limit must be an integer from 1 to 100.')
  if (maxDepth !== undefined && (!Number.isSafeInteger(maxDepth) || maxDepth < 0)) {
    throw new Error('Crawl maxDepth must be a non-negative integer.')
  }
  if (typeof entireDomain !== 'boolean') throw new Error('Crawl entireDomain must be a boolean.')
  const include = patterns(args?.include, 'Crawl include')
  const exclude = patterns(args?.exclude, 'Crawl exclude')
  const url = normalizeUrl(input)
  const seed = new URL(url)
  const seedHref = seed.href
  const last = seed.pathname.split('/').at(-1)
  const prefix = last.includes('.') ? seed.pathname.slice(0, -last.length) : seed.pathname.replace(/\/?$/, '/')
  const pathScope = value => {
    const target = new URL(value)
    if (target.origin !== seed.origin) return false
    if (!entireDomain && target.pathname !== seed.pathname && !target.pathname.startsWith(prefix)) return false
    return true
  }
  const inScope = value => {
    const target = new URL(value)
    const matches = (pattern, path) => { pattern.lastIndex = 0; return pattern.test(path) }
    return pathScope(value) && (value === seedHref || (!include.length || include.some(pattern => matches(pattern, target.pathname))))
      && (value === seedHref || !exclude.some(pattern => matches(pattern, target.pathname)))
  }
  return {
    seed, inScope, limit, maxDepth: maxDepth ?? Infinity, entireDomain, include, exclude,
    count: 0, queue: [{ url, depth: 0 }], seen: new Set([url]), visited: new Set(), lastRequest: 0,
  }
}

async function getRobots(state, read, signal, proxyUrl) {
  const url = new URL('/robots.txt', state.seed).href
  const { text, statusCode } = await read(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]), maxBytes: 512_000,
    ...(proxyUrl ? { proxyUrl } : {}),
  })
  if (statusCode >= 500 || statusCode === 429) throw new Error(`Could not verify robots.txt (HTTP ${statusCode}).`)
  const rules = robotsParser(url, statusCode >= 200 && statusCode < 300 ? text : '')
  const agents = ['FirecrawlLocal', 'Webscope']
  return {
    allowed: target => ![401, 403].includes(statusCode) && agents.every(agent => rules.isAllowed(target, agent) !== false),
    delayMs: 1_000 * Math.max(0, ...agents.map(agent => rules.getCrawlDelay(agent) || 0)),
  }
}

function discover(state, links, depth) {
  if (depth >= state.maxDepth) return
  for (const link of links) {
    if (state.seen.size >= MAX_DISCOVERED) break
    let url
    try { url = normalizeUrl(link) } catch { continue }
    if (!state.seen.has(url) && state.inScope(url) && !SKIP_ASSET.test(new URL(url).pathname)) {
      state.seen.add(url)
      state.queue.push({ url, depth: depth + 1 })
    }
  }
}

async function nextBatch(state, subprocess, signal, browser, read) {
  const started = Date.now()
  state.robots ??= await getRobots(state, read, signal, browser?.proxyUrl)
  const result = { pages: [], errors: 0, robotsBlocked: 0, nextCursor: null }
  let remaining = BATCH_TEXT
  for (let attempts = 0; attempts < BATCH_SIZE && state.queue.length && state.count < state.limit && remaining; attempts++) {
    signal.throwIfAborted()
    const candidate = state.queue[0]
    const url = candidate.url
    if (state.visited.has(url) || !state.robots.allowed(url)) {
      if (!state.visited.has(url)) result.robotsBlocked++
      state.visited.add(url)
      state.queue.shift()
      continue
    }
    const wait = Math.max(0, state.lastRequest + state.robots.delayMs - Date.now())
    if (Date.now() - started + wait > 85_000) break
    if (wait) await delay(wait, undefined, { signal })
    state.lastRequest = Date.now()
    let response
    try { response = await scrapePageWithLinks(subprocess, url, [signal], browser) }
    catch (error) {
      signal.throwIfAborted()
      if (url === state.seed.href) throw error
      result.errors++
    }
    state.queue.shift()
    const alreadyRead = response && state.visited.has(response.page.url)
    state.visited.add(url)
    if (!response || alreadyRead) continue
    const { page, links } = response
    if (!state.inScope(page.url)) { result.errors++; continue }
    if (!state.robots.allowed(page.url)) { result.robotsBlocked++; continue }
    state.visited.add(page.url)
    if (page.markdown.length > remaining) {
      page.markdown = page.markdown.slice(0, remaining).replace(/[\uD800-\uDBFF]$/u, '')
      page.truncated = true
    }
    remaining -= page.markdown.length
    result.pages.push(page)
    state.count++
    if (state.count < state.limit) discover(state, links, candidate.depth)
  }
  return result
}

export function createCrawler({ read = readPublic } = {}) {
  const entries = new Map()
  return async (subprocess, args, signals, browser, sessionId) => {
    const signal = AbortSignal.any([...signals, AbortSignal.timeout(120_000)])
    signal.throwIfAborted()
    if (typeof sessionId !== 'string' || !sessionId.trim()) throw new Error('A session ID is required to crawl.')
    const now = Date.now()
    for (const [key, entry] of entries) if (!entry.busy && entry.expires <= now) entries.delete(key)
    if (args?.url === '' || args?.cursor === '') {
      args = { ...args }
      if (args.url === '') delete args.url
      if (args.cursor === '') delete args.cursor
    }
    const cursor = args?.cursor
    let entry
    let key
    if (cursor !== undefined) {
      if (!args || Object.keys(args).some(name => name !== 'cursor')) throw new Error('Continue with cursor alone.')
      entry = entries.get(cursor)
      if (!entry || entry.sessionId !== sessionId) throw new Error('Unknown or expired crawl cursor for this session.')
      if (entry.busy) throw new Error('This crawl cursor is already in use.')
      key = cursor
    } else {
      if (entries.size >= MAX_STATES) throw new Error('Too many active crawls. Finish a crawl or let an idle cursor expire.')
      key = randomUUID()
      entry = { sessionId, state: newState(args) }
      entries.set(key, entry)
    }
    entry.busy = true
    // Commit the whole batch at once. A cancelled continuation can reuse its original cursor.
    const state = {
      ...entry.state, queue: entry.state.queue.map(item => ({ ...item })), seen: new Set(entry.state.seen),
      visited: new Set(entry.state.visited), include: entry.state.include.slice(), exclude: entry.state.exclude.slice(),
    }
    try {
      const result = await nextBatch(state, subprocess, signal, browser, read)
      signal.throwIfAborted()
      entries.delete(key)
      if (state.queue.length && state.count < state.limit) {
        result.nextCursor = randomUUID()
        entries.set(result.nextCursor, { sessionId, state, expires: Date.now() + TTL })
      }
      return result
    } catch (error) {
      if (cursor === undefined) entries.delete(key)
      else entry.state.lastRequest = Math.max(entry.state.lastRequest, state.lastRequest)
      throw error
    } finally { entry.busy = false }
  }
}
