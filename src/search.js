import { normalizeUrl } from './firecrawl.js'
import { clipText } from './web-backends.js'

const MAX_QUERIES = 10
const MAX_SOURCES = 10
const sourceFields = ['title', 'snippet', 'summary', 'publishedAt']

export function searchTool(search, signals) {
  return {
    name: 'webscope_search',
    description: 'Search the web for current information. Returns an optional summary answer and a list of source URLs.',
    parameters: {
      type: 'object',
      properties: { queries: { type: 'array', description: '1–10 search queries; their results are merged.', items: { type: 'string' } } },
      required: ['queries'],
    },
    output: {
      schema: {
        type: 'object', required: ['sources', 'truncated'], additionalProperties: false,
        properties: {
          content: { type: 'string' }, truncated: { type: 'boolean' },
          sources: { type: 'array', items: {
            type: 'object', required: ['url'], additionalProperties: false,
            properties: Object.fromEntries(['url', ...sourceFields].map(key => [key, { type: 'string' }])),
          } },
        },
      },
      render: (_args, result) => [{ type: 'text', text: renderSearch(result) }],
      presentationMeta: (_args, { content, sources, truncated }) => ({
        sources: sources.map(({ summary, ...source }) => source), truncated,
        ...(content ? { answer: content } : {}),
      }),
    },
    timeoutMs: 50_000,
    isConcurrencySafe: () => true,
    execute: async ({ queries }, exec) => runQueries(queries, search, exec, signals(exec)),
    presentCall: ({ queries }) => ({ card: 'generic', kind: 'search', title: queries.join(', '), rawInput: queries.join(', ') }),
    presentResult: ({ queries }, result) => result.isError || !result.meta ? undefined : {
      card: 'web', kind: 'search', title: queries.join(', '), ...result.meta,
    },
  }
}

async function runQueries(input, search, exec, signals) {
  if (!Array.isArray(input) || input.length < 1 || input.length > MAX_QUERIES || input.some(query => typeof query !== 'string' || !query.trim())) {
    throw new Error('Provide 1–10 non-empty search queries.')
  }
  const queries = [...new Set(input)]
  const batch = new AbortController()
  const signal = AbortSignal.any([...signals, batch.signal])
  let failure
  const settled = await Promise.allSettled(queries.map(async query => {
    try { return await search(query, exec, signal) }
    catch (error) {
      failure ??= error
      batch.abort(failure)
      throw error
    }
  }))
  signal.throwIfAborted()
  return mergeResults(queries, settled.map(result => result.value))
}

function modelSource(value) {
  let url
  try { url = normalizeUrl(value?.url) } catch { return }
  const source = { url }
  for (const key of sourceFields) {
    if (typeof value[key] === 'string' && value[key].trim()) source[key] = clipText(value[key].replace(/\s+/g, ' ').trim(), key === 'summary' ? 800 : 400)
  }
  return source
}

function mergeResults(queries, results) {
  const seen = new Set()
  const sources = []
  let truncated = results.some(result => result.truncated)
  const lists = results.map(result => result.sources.map(modelSource).filter(Boolean))
  const maxRank = Math.max(...lists.map(list => list.length))
  for (let rank = 0; rank < maxRank; rank++) {
    for (const list of lists) {
      const source = list[rank]
      if (!source || seen.has(source.url)) continue
      seen.add(source.url)
      if (sources.length < MAX_SOURCES) sources.push(source)
      else truncated = true
    }
  }
  const answer = results.flatMap(({ content }, index) => {
    if (typeof content !== 'string' || !content.trim()) return []
    const text = clipText(content.trim(), 2400)
    if (text.length < content.trim().length) truncated = true
    return [queries.length === 1 ? text : `### ${clipText(queries[index], 200)}\n\n${text}`]
  }).join('\n\n')
  return { ...(answer ? { content: answer } : {}), sources, truncated }
}

function renderSearch({ content, sources, truncated }) {
  const parts = ['External web content follows.']
  if (content) parts.push(content)
  if (sources.length) {
    const lines = sources.map(({ url, title, snippet, summary, publishedAt }) => {
      const label = (title || new URL(url).hostname).replace(/[\[\]\\]/g, '\\$&')
      const excerpt = summary || snippet
      return `- [${label}](<${url}>)${excerpt ? ` — ${excerpt}` : ''}${publishedAt ? ` (${publishedAt})` : ''}`
    })
    parts.push(`Sources:\n${lines.join('\n')}`)
  } else if (!content) parts.push('No results found.')
  if (truncated) parts.push('(Output truncated.)')
  return parts.join('\n\n')
}
