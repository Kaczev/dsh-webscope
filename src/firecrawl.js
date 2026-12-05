import { statSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

export const EXECUTABLE = fileURLToPath(new URL('../vendor/firecrawl-local-win32-x64.exe', import.meta.url))
export const BROWSER_MODES = ['auto', 'always', 'never']
export const PAGE_FORMATS = ['markdown', 'html', 'rawHtml', 'links']
export const BROWSER_PATH_PATTERN = /^(?:[a-z]:[\\/](?:[^<>:"/\\|?*\x00-\x1f]+[\\/])*[^<>:"/\\|?*\x00-\x1f]+\.exe)?$(?![\s\S])/i
const PROXY_URL_PATTERN = /^(?:\s*|\s*http:\/\/(127\.0\.0\.1|\[::1\]):0*([1-9][0-9]{0,3}|[1-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5])\/?\s*)$(?![\s\S])/i
const MAX_URL_LENGTH = 4096
const MAX_STDOUT_BYTES = 2 * 1024 * 1024
const MAX_MARKDOWN_LENGTH = 60_000
const MAX_CONTENT_LENGTH = 60_000
const SCRAPE_TIMEOUT_MS = 23_000
const PROCESS_TIMEOUT_MS = 28_000
const GRACE_MS = 500
const LOCAL_ENGINES = new Set(['local-fetch', 'local-browser', 'local-pdf', 'local-document'])
const unresolvedPages = new WeakSet()

export function hasUnresolvedJsShell(page) {
  return unresolvedPages.has(page)
}

const DIRECT_ENV = Object.freeze({
  FIRECRAWL_CLOUD: 'off',
  FIRECRAWL_API_KEY: undefined,
  FIRECRAWL_API_URL: undefined,
  FIRECRAWL_CLI_CREDENTIALS: '',
  FIRECRAWL_LOCAL_HOME: undefined,
  FIRECRAWL_LOCAL_USER_AGENT: undefined,
  FIRECRAWL_LOCAL_HTTP_PROXY: undefined,
  HOME: undefined,
  USERPROFILE: undefined,
  HTTP_PROXY: undefined,
  HTTPS_PROXY: undefined,
  ALL_PROXY: undefined,
  NO_PROXY: '*',
})

export function normalizeUrl(input) {
  if (typeof input !== 'string' || input.length > MAX_URL_LENGTH || !/^https?:\/\//i.test(input)
    || /[\u0000-\u0020\u007f\\]/u.test(input)) {
    throw new Error('Expected an absolute HTTP(S) URL of at most 4096 characters.')
  }
  const url = URL.parse(input)
  if (!url || !url.hostname || url.username || url.password) {
    throw new Error('Expected an absolute HTTP(S) URL without credentials.')
  }
  url.hash = ''
  if (url.href.length > MAX_URL_LENGTH) throw new Error('The normalized URL exceeds 4096 characters.')
  return url.href
}

function normalizeProxyUrl(input = '') {
  if (typeof input === 'string') {
    const match = PROXY_URL_PATTERN.exec(input)
    if (match) return match[1] ? `http://${match[1]}:${match[2]}` : ''
  }
  throw new Error('Webscope proxy must be a loopback HTTP URL with an explicit port (127.0.0.1 or [::1]).')
}

export function getBrowserEnv(browserMode, browserPath, proxyUrl) {
  const env = { ...DIRECT_ENV, FIRECRAWL_LOCAL_HTTP_PROXY: normalizeProxyUrl(proxyUrl) || undefined }
  if (!BROWSER_MODES.includes(browserMode)) throw new Error('Invalid Webscope browser mode.')
  if (browserMode === 'never' || browserPath === '') {
    return { ...env, FIRECRAWL_CHROME_PATH: undefined }
  }
  if (typeof browserPath !== 'string' || !BROWSER_PATH_PATTERN.test(browserPath)
    || !statSync(browserPath, { throwIfNoEntry: false })?.isFile()) {
    throw new Error('Webscope鈥檚 browser path must point to a local Chromium executable on the DSH host.')
  }
  return { ...env, FIRECRAWL_CHROME_PATH: browserPath }
}

function clip(text, maximum = MAX_CONTENT_LENGTH) {
  const truncated = text.length > maximum
  return {
    value: truncated ? text.slice(0, maximum).replace(/[\uD800-\uDBFF]$/u, '') : text,
    truncated,
  }
}

function parseResult(stdout, exitCode, { browserMode, format, withLinks, proxyUrl, logger, elapsedMs }) {
  if (stdout?.lossy) throw new Error('Firecrawl Local output exceeded the capture limit.')
  if (!stdout?.text) throw new Error('Firecrawl Local returned no result.')

  let envelope
  try { envelope = JSON.parse(stdout.text) } catch { throw new Error('Firecrawl Local returned invalid JSON.') }
  if (envelope?.success === false) {
    switch (envelope.code) {
      case 'BLOCKED_TARGET': throw new Error('Firecrawl Local refused the target. Only public HTTP(S) pages are allowed.')
      case 'SCRAPE_TIMEOUT': throw new Error('Firecrawl Local timed out.')
      case 'RESPONSE_TOO_LARGE': throw new Error('The page exceeded the Firecrawl Local response limit.')
      default: throw new Error(proxyUrl ? 'Firecrawl Local could not fetch the page through the detected local proxy.' : 'Firecrawl Local could not fetch the page.')
    }
  }
  const data = envelope?.data
  if (exitCode !== 0 || envelope?.success !== true || data?.source !== 'local'
    || !Number.isInteger(data.metadata?.statusCode) || data.metadata.statusCode < 100 || data.metadata.statusCode > 599) {
    throw new Error('Firecrawl Local returned an unexpected result.')
  }
  const { statusCode, engine, renderedJsShellUnresolved } = data.metadata
  const unresolved = renderedJsShellUnresolved === true
  if (LOCAL_ENGINES.has(engine)) {
    logger?.info('Firecrawl Local scrape %o', { engine, browserMode, statusCode, elapsedMs, renderedJsShellUnresolved: unresolved })
  }
  if (data.blocked === true) throw new Error(`The site did not serve the page to Firecrawl Local (HTTP ${statusCode}).`)
  if (browserMode === 'always' && engine !== 'local-browser') {
    throw new Error('Firecrawl Local could not render the page with a Chromium browser.')
  }
  const url = normalizeUrl(data.metadata.url)
  const incomplete = Boolean(data.warning) || unresolved
  if (format === 'links') {
    if (!Array.isArray(data.links) || data.links.some(link => typeof link !== 'string')) {
      throw new Error('Firecrawl Local returned an unexpected links result.')
    }
    const links = []
    let length = 0
    for (const link of data.links) {
      if (length + link.length + 1 > MAX_CONTENT_LENGTH) break
      links.push(link)
      length += link.length + 1
    }
    return { url, statusCode, links, truncated: links.length !== data.links.length, incomplete }
  }
  const field = format
  if (typeof data[field] !== 'string') throw new Error('Firecrawl Local returned an unexpected result.')
  const { value, truncated } = format === 'markdown' ? clip(data[field], MAX_MARKDOWN_LENGTH) : clip(data[field])
  const result = { url, statusCode, [field]: value, truncated, incomplete }
  if (unresolved && format === 'markdown' && !withLinks) unresolvedPages.add(result)
  if (!withLinks) return result
  if (!Array.isArray(data.links) || data.links.some(link => typeof link !== 'string')) {
    throw new Error('Firecrawl Local returned an unexpected links result.')
  }
  const links = []
  let linkTextLength = 0
  for (const link of data.links) {
    if (linkTextLength + link.length + 1 > MAX_CONTENT_LENGTH) break
    links.push(link)
    linkTextLength += link.length + 1
  }
  return { ...result, links }
}

async function scrape(subprocess, input, signals, { browserMode = 'auto', browserPath = '', proxyUrl, logger } = {}, options = {}) {
  const url = normalizeUrl(input)
  const format = options.format === '' ? 'markdown' : options.format ?? 'markdown'
  const fullPage = options.fullPage ?? false
  if (!PAGE_FORMATS.includes(format)) throw new Error('Invalid Webscope output format.')
  if (typeof fullPage !== 'boolean') throw new Error('fullPage must be a boolean.')
  const deadline = AbortSignal.timeout(PROCESS_TIMEOUT_MS)
  const signal = AbortSignal.any([...signals, deadline])
  signal.throwIfAborted()
  const env = getBrowserEnv(browserMode, browserPath, proxyUrl)
  const startedAt = performance.now()

  let handle
  let exitCode
  try {
    const formatArg = options.withLinks ? 'markdown,links' : format
    handle = subprocess.spawn({
      argv: [EXECUTABLE, '--browser', browserMode, 'scrape', '--public-only', '--format', formatArg,
        ...((fullPage || format === 'links') ? ['--full-page'] : []), '--timeout', String(SCRAPE_TIMEOUT_MS), '--', url],
      cwd: dirname(EXECUTABLE),
      stdio: { stdin: 'ignore', stdout: { maxBytes: MAX_STDOUT_BYTES }, stderr: { maxBytes: 4096 } },
      env,
      graceMs: GRACE_MS,
      signal,
    })
    const outcome = await handle.done
    exitCode = outcome.exitCode
  } catch (error) {
    if (!signal.aborted) throw new Error('Could not run the bundled Firecrawl Local executable.', { cause: error })
  } finally {
    if (handle) {
      handle.terminate()
      if (!await handle.waitForExit(AbortSignal.timeout(3_000))) throw new Error('Could not confirm that Firecrawl Local exited.')
    }
  }
  for (const caller of signals) caller.throwIfAborted()
  if (deadline.aborted) throw new Error('Firecrawl Local timed out.')
  return parseResult(handle.collected.stdout?.readFrom(0), exitCode, {
    browserMode, format, withLinks: Boolean(options.withLinks), proxyUrl, logger,
    elapsedMs: Math.round(performance.now() - startedAt),
  })
}

export function scrapePage(subprocess, url, signals, browserOptions, options) {
  return scrape(subprocess, url, signals, browserOptions, options)
}

export function scrapePageWithLinks(subprocess, url, signals, browserOptions) {
  return scrape(subprocess, url, signals, browserOptions, { format: 'markdown', fullPage: false, withLinks: true })
    .then(result => ({ page: { url: result.url, statusCode: result.statusCode, markdown: result.markdown, truncated: result.truncated, incomplete: result.incomplete }, links: result.links }))
}
