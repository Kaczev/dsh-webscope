import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

export const EXECUTABLE = fileURLToPath(new URL('../vendor/firecrawl-local-win32-x64.exe', import.meta.url))
const MAX_URL_LENGTH = 4096
const MAX_STDOUT_BYTES = 2 * 1024 * 1024
const MAX_MARKDOWN_LENGTH = 60_000
const SCRAPE_TIMEOUT_MS = 23_000
const PROCESS_TIMEOUT_MS = 28_000
const GRACE_MS = 500

// A proxy could resolve hosts outside Firecrawl's guarded DNS resolver.
const DIRECT_ENV = Object.freeze({
  FIRECRAWL_CLOUD: 'off',
  FIRECRAWL_API_KEY: undefined,
  FIRECRAWL_API_URL: undefined,
  FIRECRAWL_CLI_CREDENTIALS: '',
  FIRECRAWL_LOCAL_HOME: undefined,
  FIRECRAWL_LOCAL_USER_AGENT: undefined,
  HOME: undefined,
  USERPROFILE: undefined,
  HTTP_PROXY: undefined,
  HTTPS_PROXY: undefined,
  ALL_PROXY: undefined,
  NO_PROXY: '*',
})

function normalizeUrl(input) {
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

function parseResult(stdout, exitCode) {
  if (stdout?.lossy) throw new Error('Firecrawl Local output exceeded the capture limit.')
  if (!stdout?.text) throw new Error('Firecrawl Local returned no result.')

  let envelope
  try {
    envelope = JSON.parse(stdout.text)
  } catch {
    throw new Error('Firecrawl Local returned invalid JSON.')
  }
  if (envelope?.success === false) {
    switch (envelope.code) {
      case 'BLOCKED_TARGET': throw new Error('Firecrawl Local refused the target. Only public HTTP(S) pages are allowed.')
      case 'SCRAPE_TIMEOUT': throw new Error('Firecrawl Local timed out.')
      case 'RESPONSE_TOO_LARGE': throw new Error('The page exceeded the Firecrawl Local response limit.')
      default: throw new Error('Firecrawl Local could not fetch the page.')
    }
  }
  const data = envelope?.data
  if (exitCode !== 0 || envelope?.success !== true || data?.source !== 'local'
    || typeof data.markdown !== 'string' || !Number.isInteger(data.metadata?.statusCode)
    || data.metadata.statusCode < 100 || data.metadata.statusCode > 599) {
    throw new Error('Firecrawl Local returned an unexpected result.')
  }
  const { statusCode } = data.metadata
  if (data.blocked === true) throw new Error(`The site did not serve the page to Firecrawl Local (HTTP ${statusCode}).`)
  const url = normalizeUrl(data.metadata.url)
  const truncated = data.markdown.length > MAX_MARKDOWN_LENGTH
  const markdown = truncated
    ? data.markdown.slice(0, MAX_MARKDOWN_LENGTH).replace(/[\uD800-\uDBFF]$/u, '')
    : data.markdown
  return { url, statusCode, markdown, truncated, incomplete: Boolean(data.warning) }
}

export async function scrapePage(subprocess, input, signals) {
  const url = normalizeUrl(input)
  const deadline = AbortSignal.timeout(PROCESS_TIMEOUT_MS)
  const signal = AbortSignal.any([...signals, deadline])
  signal.throwIfAborted()

  let handle
  let exitCode
  try {
    handle = subprocess.spawn({
      argv: [EXECUTABLE, '--browser', 'never', 'scrape', '--public-only', '--format', 'markdown',
        '--timeout', String(SCRAPE_TIMEOUT_MS), '--', url],
      cwd: dirname(EXECUTABLE),
      stdio: { stdin: 'ignore', stdout: { maxBytes: MAX_STDOUT_BYTES }, stderr: { maxBytes: 4096 } },
      env: DIRECT_ENV,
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
      if (!await handle.waitForExit(AbortSignal.timeout(3_000))) {
        throw new Error('Could not confirm that Firecrawl Local exited.')
      }
    }
  }
  for (const caller of signals) caller.throwIfAborted()
  if (deadline.aborted) throw new Error('Firecrawl Local timed out.')
  return parseResult(handle.collected.stdout?.readFrom(0), exitCode)
}
