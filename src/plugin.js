import { existsSync } from 'node:fs'
import { EXECUTABLE, PAGE_FORMATS, scrapePage } from './firecrawl.js'
import { createCrawler } from './crawl.js'
import { mapSite } from './map.js'
import { detectProxy } from './proxy.js'
import { createWebBackends, configValue } from './web-backends.js'
import { searchTool } from './search.js'

const TOOL_NAMES = ['webscope_search', 'webscope_fetch', 'webscope_crawl', 'webscope_map']
function pageSchema(format, remote = false) {
  return {
    type: 'object', additionalProperties: false,
    required: ['url', 'statusCode', format, 'truncated', 'incomplete'],
    properties: {
      url: { type: 'string' },
      statusCode: remote ? { oneOf: [{ type: 'integer' }, { type: 'null' }] } : { type: 'integer' },
      [format]: format === 'links' ? { type: 'array', items: { type: 'string' } } : { type: 'string' },
      ...(remote ? { modelAssisted: { type: 'boolean' } } : {}),
      truncated: { type: 'boolean' }, incomplete: { type: 'boolean' },
    },
  }
}

export function registerWebscope(ctx, config, copy, resolveProxy = detectProxy) {
  const current = key => configValue(config, key)
  if (process.platform !== 'win32' || process.arch !== 'x64' || !existsSync(EXECUTABLE)) {
    throw new Error('Webscope requires its bundled Firecrawl Local executable for Windows x64.')
  }

  const lifetime = new AbortController()
  const logger = ctx.logger('webscope')
  ctx.effect(() => () => lifetime.abort(), 'Webscope tool lifetime')
  const signals = exec => [exec.signal, lifetime.signal]
  const browser = async exec => ({
    browserMode: current('browserMode'), browserPath: current('browserPath'), logger,
    proxyUrl: await resolveProxy({ signal: AbortSignal.any(signals(exec)) }),
  })
  const crawl = createCrawler()
  const backends = createWebBackends(ctx, config, async (args, exec, signal) =>
    scrapePage(ctx.subprocess, args.url, [signal], await browser(exec), { format: args.format, fullPage: args.fullPage }))

  ctx.tools.register(searchTool(backends.search, signals))
  ctx.tools.register({
    name: 'webscope_fetch',
    description: copy.description,
    parameters: {
      type: 'object', additionalProperties: false, required: ['url'],
      properties: {
        url: { type: 'string', description: copy.url },
        format: { type: 'string', enum: PAGE_FORMATS, description: 'The output format: markdown, html, rawHtml, or links. Defaults to markdown.' },
        fullPage: { type: 'boolean', description: 'Whether to keep navigation, headers, and footers in page content. Ignored when format is links. Defaults to false.' },
      },
    },
    output: {
      schema: { oneOf: PAGE_FORMATS.map(format => pageSchema(format, format === 'markdown')) },
      render: (_args, result) => [{ type: 'text', text: renderPage(result) }],
      presentationMeta: (_args, { url, statusCode, truncated }) => ({ url, ...(statusCode === null ? {} : { statusCode }), truncated }),
    },
    timeoutMs: 78_000,
    isConcurrencySafe: () => true,
    execute: (args, exec) => backends.fetch(args, exec, AbortSignal.any(signals(exec))),
    presentCall: args => typeof args?.url === 'string'
      ? { card: 'generic', kind: 'fetch', title: args.url, rawInput: args.url }
      : undefined,
    presentResult: (args, result) => result.isError || !result.meta ? undefined : {
      card: 'web', kind: 'fetch', title: args.url, ...result.meta,
    },
  })

  ctx.tools.register({
    name: 'webscope_crawl',
    description: 'Read pages under a starting URL as Markdown, with optional scope and depth controls. Start with a URL or continue with the returned cursor.',
    parameters: {
      type: 'object', additionalProperties: false,
      properties: {
        url: { type: 'string', description: 'The public HTTP(S) URL to start from. Set this only when starting a crawl.' },
        limit: { type: 'integer', description: 'The maximum total pages to read across all batches. Set this only when starting a crawl. Defaults to 10.' },
        maxDepth: { type: 'integer', description: 'The maximum link depth from the starting URL. Set this only when starting a crawl.' },
        entireDomain: { type: 'boolean', description: 'Whether to follow links anywhere on the starting origin. Set this only when starting a crawl. Defaults to false.' },
        include: { type: 'array', items: { type: 'string' }, description: 'Regular expressions for paths to follow. Any match includes a path. Set this only when starting a crawl.' },
        exclude: { type: 'array', items: { type: 'string' }, description: 'Regular expressions for paths to skip. Exclusions take precedence. Set this only when starting a crawl.' },
        cursor: { type: 'string', description: 'The cursor from the previous batch. Pass it alone when continuing a crawl.' },
      },
    },
    output: {
      schema: {
        type: 'object', required: ['pages', 'errors', 'robotsBlocked', 'nextCursor'], additionalProperties: false,
        properties: {
          pages: { type: 'array', items: pageSchema('markdown') }, errors: { type: 'integer' }, robotsBlocked: { type: 'integer' },
          nextCursor: { oneOf: [{ type: 'string' }, { type: 'null' }] },
        },
      },
      render: (_args, { pages, errors, robotsBlocked, nextCursor }) => [{ type: 'text', text: [
        `Read ${pages.length} page(s).`,
        nextCursor ? `nextCursor: ${nextCursor}` : 'End of crawl.',
        errors && `Failed to read ${errors} page(s).`,
        robotsBlocked && `Skipped ${robotsBlocked} URL(s) under robots.txt.`,
        ...pages.map(renderPage),
      ].filter(Boolean).join('\n\n') }],
    },
    timeoutMs: 125_000,
    execute: async (args, exec) => crawl(ctx.subprocess, args, signals(exec), await browser(exec), exec.agent?.session.id),
  })

  ctx.tools.register({
    name: 'webscope_map',
    description: 'Discover site URLs from sitemaps and the starting page.',
    parameters: {
      type: 'object', additionalProperties: false, required: ['url'],
      properties: {
        url: { type: 'string', description: 'Public HTTP(S) URL to start from.' },
        search: { type: 'string', description: 'Text to match in discovered URLs.' },
      },
    },
    output: {
      schema: {
        type: 'object', required: ['urls', 'truncated'], additionalProperties: false,
        properties: { urls: { type: 'array', items: { type: 'string' } }, truncated: { type: 'boolean' } },
      },
      render: (_args, { urls, truncated }) => [{ type: 'text', text: [
        urls.length ? urls.join('\n') : 'No matching URLs discovered.',
        truncated && 'Discovery or output limit reached. Results may be incomplete.',
      ].filter(Boolean).join('\n\n') }],
    },
    timeoutMs: 65_000,
    isConcurrencySafe: () => true,
    execute: async (args, exec) => mapSite(ctx.subprocess, args, signals(exec), await browser(exec)),
  })

  ctx.systemPrompt.section({
    name: 'tool:webscope',
    order: ctx.systemPrompt.getSectionOrder('TOOL_WEB_FETCH'),
    text: ({ scope, toolSet }) => TOOL_NAMES.some(name => ctx.tools.get(name, scope, toolSet)) ? copy.prompt : '',
  })
}

function renderPage(page) {
  const { url, statusCode, truncated, incomplete } = page
  const format = PAGE_FORMATS.find(key => Object.hasOwn(page, key))
  const status = statusCode === null ? '' : ` (HTTP ${statusCode})`
  const header = page.modelAssisted ? `Read ${url} (model-assisted Markdown)` : `Fetched ${url}${status}`
  const notice = 'External web content follows.'
  const content = format === 'links' ? JSON.stringify({ links: page.links }) : page[format] || '(No content extracted.)'
  const warning = incomplete ? '\n\n(The provider reported that the result may be incomplete.)' : ''
  const footer = truncated ? '\n\n(Output truncated.)' : ''
  return `${header}\n\n${notice}\n\n${content}${warning}${footer}`
}
