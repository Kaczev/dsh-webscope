import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import robotsParser from 'robots-parser'
import { normalizeUrl, scrapePageWithLinks } from './firecrawl.js'
import { readPublic } from './public-http.js'

const BATCH_SIZE = 5
const BATCH_TEXT = 120_000
const TTL = 30 * 60_000
const MAX_STATES = 64
const MAX_DISCOVERED = 1_000
const SKIP_ASSET = /\.(?:png|jpe?g|gif|webp|svg|ico|bmp|tiff?|avif|css|m?js|map|woff2?|[ot]tf|eot|mp[34]|m4a|mov|avi|webm|wav|ogg|zip|gz|tar|tgz|bz2|7z|rar|dmg|exe|msi|pkg|deb|rpm|apk|iso|bin|pdf|docx?|xlsx?|pptx?|csv|epub)$/i

function newState(input, limit = 10) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error('Crawl limit must be an integer from 1 to 100.')
  const url = normalizeUrl(input)
  const seed = new URL(url)
  const last = seed.pathname.split('/').at(-1)
  const prefix = last.includes('.') ? seed.pathname.slice(0, -last.length) : seed.pathname.replace(/\/?$/, '/')
  const inScope = value => {
    const target = new URL(value)
    return target.origin === seed.origin && (target.pathname === seed.pathname || target.pathname.startsWith(prefix))
  }
  return { seed, inScope, limit, count: 0, queue: [url], seen: new Set([url]), visited: new Set(), lastRequest: 0 }
}

async function getRobots(state, read, signal) {
  const url = new URL('/robots.txt', state.seed).href
  const { text, statusCode } = await read(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]), maxBytes: 512_000 })
  if (statusCode >= 500 || statusCode === 429) throw new Error(`Could not verify robots.txt (HTTP ${statusCode}).`)
  const rules = robotsParser(url, statusCode >= 200 && statusCode < 300 ? text : '')
  const agents = ['FirecrawlLocal', 'Webscope']
  return {
    allowed: target => ![401, 403].includes(statusCode) && agents.every(agent => rules.isAllowed(target, agent) !== false),
    delayMs: 1_000 * Math.max(0, ...agents.map(agent => rules.getCrawlDelay(agent) || 0)),
  }
}

function discover(state, links) {
  for (const link of links) {
    if (state.seen.size >= MAX_DISCOVERED) break
    let url
    try { url = normalizeUrl(link) } catch { continue }
    if (!state.seen.has(url) && state.inScope(url) && !SKIP_ASSET.test(new URL(url).pathname)) {
      state.seen.add(url)
      state.queue.push(url)
    }
  }
}

async function nextBatch(state, subprocess, signal, browser, read) {
  const started = Date.now()
  state.robots ??= await getRobots(state, read, signal)
  const result = { pages: [], errors: 0, robotsBlocked: 0, nextCursor: null }
  let remaining = BATCH_TEXT
  for (let attempts = 0; attempts < BATCH_SIZE && state.queue.length && state.count < state.limit && remaining; attempts++) {
    signal.throwIfAborted()
    const url = state.queue[0]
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
    if (state.count < state.limit) discover(state, links)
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
    const cursor = args?.cursor
    let entry
    let key
    if (cursor !== undefined) {
      if (args.url !== undefined || args.limit !== undefined) throw new Error('Continue with cursor alone.')
      entry = entries.get(cursor)
      if (!entry || entry.sessionId !== sessionId) throw new Error('Unknown or expired crawl cursor for this session.')
      if (entry.busy) throw new Error('This crawl cursor is already in use.')
      key = cursor
    } else {
      if (entries.size >= MAX_STATES) throw new Error('Too many active crawls. Finish a crawl or let an idle cursor expire.')
      key = randomUUID()
      entry = { sessionId, state: newState(args?.url, args?.limit) }
      entries.set(key, entry)
    }
    entry.busy = true
    // Commit the whole batch at once. A cancelled continuation can reuse its original cursor.
    const state = { ...entry.state, queue: [...entry.state.queue], seen: new Set(entry.state.seen), visited: new Set(entry.state.visited) }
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
