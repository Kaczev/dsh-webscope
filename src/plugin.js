import { existsSync } from 'node:fs'
import { EXECUTABLE, scrapePage } from './firecrawl.js'

const TOOL_NAME = 'webscope_fetch'

const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['url', 'statusCode', 'markdown', 'truncated', 'incomplete'],
  properties: {
    url: { type: 'string' },
    statusCode: { type: 'integer' },
    markdown: { type: 'string' },
    truncated: { type: 'boolean' },
    incomplete: { type: 'boolean' },
  },
}

export function registerWebscope(ctx, config, copy) {
  const current = key => typeof config[key]?.get === 'function' ? config[key].get() : config[key]
  if (process.platform !== 'win32' || process.arch !== 'x64' || !existsSync(EXECUTABLE)) {
    throw new Error('Webscope requires its bundled Firecrawl Local executable for Windows x64.')
  }

  const lifetime = new AbortController()
  ctx.effect(() => () => lifetime.abort(), 'Webscope fetch lifetime')

  // Both registries already bind their own registrations to the active Cordis fiber.
  ctx.tools.register({
    name: TOOL_NAME,
    description: copy.description,
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['url'],
      properties: { url: { type: 'string', description: copy.url } },
    },
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, result) => [{ type: 'text', text: renderPage(result) }],
      presentationMeta: (_args, { url, statusCode, truncated }) => ({ url, statusCode, truncated }),
    },
    timeoutMs: 30_000,
    isConcurrencySafe: () => true,
    execute: (args, exec) => scrapePage(ctx.subprocess, args?.url, [exec.signal, lifetime.signal], {
      browserMode: current('browserMode'),
      browserPath: current('browserPath'),
    }),
    presentCall: args => typeof args?.url === 'string'
      ? { card: 'generic', kind: 'fetch', title: args.url, rawInput: args.url }
      : undefined,
    presentResult: (args, result) => result.isError || !result.meta ? undefined : {
      card: 'web', kind: 'fetch', title: args.url, ...result.meta,
    },
  })

  ctx.systemPrompt.section({
    name: `tool:${TOOL_NAME}`,
    order: ctx.systemPrompt.getSectionOrder('TOOL_WEB_FETCH'),
    text: ({ scope, toolSet }) => ctx.tools.get(TOOL_NAME, scope, toolSet) ? copy.prompt : '',
  })
}

function renderPage({ url, statusCode, markdown, truncated, incomplete }) {
  const header = `Fetched ${url} (HTTP ${statusCode})`
  const notice = 'External web content follows.'
  const content = markdown || '(No main text extracted.)'
  const warning = incomplete ? '\n\n(Firecrawl Local reported that the result may be incomplete.)' : ''
  const footer = truncated ? '\n\n(Markdown truncated.)' : ''
  return `${header}\n\n${notice}\n\n${content}${warning}${footer}`
}
