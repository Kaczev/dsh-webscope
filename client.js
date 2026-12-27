window.__ModuleLoader__.load({
  id: 'dsh-webscope',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const bundle = 'dsh-webscope'
    const namespace = 'webscope-fetch'
    const locale = 'settings.webscope'
    const slot = 'plugins.bundle.config'
    const tools = {
      search: {
        modes: ['auto', 'selected', 'deepseek', 'custom'],
        deepseek: 'WEBSCOPE_SEARCH_DEEPSEEK_API_KEY',
        custom: 'WEBSCOPE_SEARCH_API_KEY',
      },
      fetch: {
        modes: ['auto', 'local', 'selected', 'deepseek', 'custom'],
        deepseek: 'WEBSCOPE_FETCH_DEEPSEEK_API_KEY',
        custom: 'WEBSCOPE_FETCH_API_KEY',
      },
    }
    const deepSeekRefs = Object.values(tools).map(tool => tool.deepseek)
    const defaults = {
      searchMode: 'auto', fetchMode: 'auto',
      searchProtocol: 'responses', fetchProtocol: 'responses', searchUrl: '', fetchUrl: '',
      browserMode: 'auto', browserPath: '', disableOriginalSearch: true, disableOriginalFetch: true,
    }
    const protocols = ['responses', 'messages', 'deepseek']
    const browserModes = ['auto', 'always', 'never']
    const inheritedSources = ['env', 'project-env', 'user-env']
    // Match the Host schema. Only the Host can check whether this file exists.
    const pathPattern = /^(?:[a-z]:[\\/](?:[^<>:"/\\|?*\x00-\x1f]+[\\/])*[^<>:"/\\|?*\x00-\x1f]+\.exe)?$(?![\s\S])/i
    const normalizeField = (key, value) => /(?:Url|Path)$/.test(key) ? value.trim() : value
    const usesDeepSeek = mode => mode === 'auto' || mode === 'deepseek'
    const isInherited = info => inheritedSources.includes(info?.source)
    const getSaved = snapshot => Object.fromEntries(Object.entries(defaults).map(([key, fallback]) =>
      [key, snapshot.value?.[key] ?? fallback]))

    function customEndpoint(value) {
      const input = value.trim()
      if (input.length > 4096 || !/^https?:\/\//i.test(input) || /[\u0000-\u0020\u007f\\]/u.test(input)) return ''
      try {
        const url = new URL(input)
        url.hash = ''
        return url.hostname && !url.username && !url.password && url.href.length <= 4096 ? url.href : ''
      } catch {
        return ''
      }
    }

    async function customReference(prefix, endpoint) {
      const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint))
      const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
      return `${prefix}_${hash.toUpperCase()}`
    }

    function useCustomReference(prefix, endpoint) {
      const [resolved, setResolved] = React.useState(null)
      React.useEffect(() => {
        if (!endpoint) return
        let active = true
        customReference(prefix, endpoint).then(
          ref => { if (active) setResolved({ endpoint, ref }) },
          () => { if (active) setResolved({ endpoint, ref: null }) },
        )
        return () => { active = false }
      }, [prefix, endpoint])
      if (!endpoint) return { status: 'noEndpoint' }
      if (resolved?.endpoint !== endpoint) return { status: 'loading' }
      return resolved.ref ? { status: 'ready', ref: resolved.ref } : { status: 'unavailable' }
    }

    const copy = {
      en: {
        title: 'Web tools', search: 'Search', fetch: 'Fetch', searchMode: 'Search API', fetchMode: 'Fetch method',
        auto: 'Automatic', local: 'Firecrawl Local', selected: 'Follow selected API', deepseek: 'DeepSeek API', custom: 'Custom API',
        search_auto: 'Try the selected API, then DeepSeek API. Return an error if both fail.',
        search_selected: 'Use the current model’s API address and credentials. The API must support web search.',
        search_deepseek: 'Use DSH’s configured DeepSeek search endpoint and credentials. A Webscope key uses the official DeepSeek endpoint.',
        search_custom: 'Send searches to a custom API address.',
        fetch_auto: 'For Markdown, try Firecrawl Local, the selected API, then DeepSeek API. Return an error if all fail.',
        fetch_local: 'Fetch pages with Firecrawl Local on this host.',
        fetch_selected: 'Use the current model’s API address and credentials. The API must support web fetching.',
        fetch_deepseek: 'Use DSH’s configured DeepSeek fetch endpoint and credentials. A Webscope key uses the official DeepSeek endpoint.',
        fetch_custom: 'Send fetch requests to a custom API address.',
        fetchFormats: 'Firecrawl Local is required for HTML, raw HTML, links, and full pages.',
        protocol: 'API protocol', responses: 'OpenAI Responses', messages: 'Anthropic Messages',
        searchCompatibility: 'DeepSeek Search compatible', fetchCompatibility: 'DeepSeek Fetch compatible',
        protocolHint: 'Requests use the current session’s model ID. The API must support that ID.',
        url: 'Full POST address', invalidUrl: 'Enter a full HTTP(S) address without embedded credentials.',
        key: 'API Key', deepseekKey: 'DeepSeek API Key', enterKey: 'Enter an API key', requiredKey: 'Enter an API key for this custom API.',
        searchKeyDefault: 'Uses DSH’s search credentials', fetchKeyDefault: 'Uses DSH’s fetch credentials',
        searchKeyHint: 'A Webscope key sends search requests to the official DeepSeek endpoint. Otherwise, Webscope uses DSH’s search endpoint and credentials.',
        fetchKeyHint: 'A Webscope key sends fetch requests to the official DeepSeek endpoint. Otherwise, Webscope uses DSH’s fetch endpoint and credentials.',
        customKeyHint: 'This key applies to the POST address above.', keyNoEndpoint: 'Enter a valid POST address to configure its key.',
        keyReferenceUnavailable: 'Open this settings page in a secure browser context to configure this key.',
        configured: 'Key configured', inheritedKey: 'Key configured from the environment', keyLoading: 'Checking key status…',
        keyUnavailable: 'Could not read key status.', keyReadOnly: 'This key is read-only.',
        clearKey: 'Clear saved key', undoClear: 'Undo clear', discardKey: 'Discard key edit',
        keyClearing: 'The saved key will be cleared when you save.',
        customKeyClearing: 'After clearing the saved key, this API needs a new key unless the environment supplies one.',
        keyFailed: 'Could not save this key change. Try again.', retryKeyStatus: 'Retry key status',
        advanced: 'Local fetching and built-in tools', browserMode: 'Browser mode',
        browser_auto: 'Automatic', browser_always: 'Always use browser', browser_never: 'Never use browser',
        browserHint_auto: 'Firecrawl can launch a browser when a page needs JavaScript.',
        browserHint_always: 'Render each page in a local browser. Fetching fails if browser rendering fails.',
        browserHint_never: 'Fetch pages without launching a browser.',
        browserPath: 'Browser executable path', pathPlaceholder: 'Find a Chromium browser automatically',
        invalidPath: 'Enter an absolute Windows path to a local .exe file.',
        disableOriginalSearch: 'Disable built-in', disableOriginalFetch: 'Disable built-in',
        loading: 'Loading settings…', unavailable: 'Webscope settings are unavailable.', readOnly: 'These settings are read-only.',
        retrySettings: 'Retry loading settings',
        unsaved: 'Unsaved changes', save: 'Save settings', saving: 'Saving…', saved: 'Settings saved',
        fixFields: 'Check the highlighted fields before saving.', keyStatusBlocked: 'Check the key status before saving.',
        fixBrowserPath: 'Open Local fetching and built-in tools and correct the browser path.',
        hiddenDrafts: 'Drafts for other modes or addresses are kept for when you return to them.',
        configFailed: 'Settings could not be saved. Your changes are still here.',
        failed: 'API key changes could not be saved. Your changes are still here.',
        partial: 'Some changes were saved. Retry to save the remaining changes.',
        conflict: 'Settings changed elsewhere. Load saved settings to discard your drafts and start again.',
        partialConflict: 'Some keys were saved. Settings changed elsewhere. Load saved settings to discard your drafts and start again.',
        reload: 'Load saved settings',
      },
      zh: {
        title: '网页工具', search: '搜索', fetch: '抓取', searchMode: '搜索 API', fetchMode: '抓取方式',
        auto: '自动选择', local: 'Firecrawl Local', selected: '跟随所选 API', deepseek: 'DeepSeek API', custom: '自定义 API',
        search_auto: '依次尝试跟随所选 API、DeepSeek API。全部失败后返回错误。',
        search_selected: '沿用当前会话所选模型的 API 地址和凭据。接口需支持网页搜索。',
        search_deepseek: '使用 DSH 配置的 DeepSeek 搜索地址和凭据。设置 Webscope 专用密钥后，改用 DeepSeek 官方接口。',
        search_custom: '向单独配置的地址发送搜索请求。',
        fetch_auto: '获取 Markdown 正文时，依次尝试 Firecrawl Local、跟随所选 API、DeepSeek API。全部失败后返回错误。',
        fetch_local: '使用本机 Firecrawl 抓取网页。',
        fetch_selected: '沿用当前会话所选模型的 API 地址和凭据。接口需支持读取网页。',
        fetch_deepseek: '使用 DSH 配置的 DeepSeek 抓取地址和凭据。设置 Webscope 专用密钥后，改用 DeepSeek 官方接口。',
        fetch_custom: '向单独配置的地址发送抓取请求。',
        fetchFormats: 'HTML、原始 HTML、链接列表和完整页面需要 Firecrawl Local 成功抓取。',
        protocol: '接口协议', responses: 'OpenAI Responses', messages: 'Anthropic Messages',
        searchCompatibility: 'DeepSeek Search 兼容', fetchCompatibility: 'DeepSeek Fetch 兼容',
        protocolHint: '请求沿用当前会话的模型 ID，接口须支持该 ID。',
        url: '完整 POST 地址', invalidUrl: '请输入不含用户名或密码的完整 HTTP(S) 地址。',
        key: 'API Key', deepseekKey: 'DeepSeek API Key', enterKey: '输入 API Key', requiredKey: '请输入此自定义 API 的密钥。',
        searchKeyDefault: '留空时使用 DSH 的搜索凭据', fetchKeyDefault: '留空时使用 DSH 的抓取凭据',
        searchKeyHint: '设置 Webscope 专用密钥后，搜索请求将发送至 DeepSeek 官方接口。留空时沿用 DSH 的搜索地址和凭据。',
        fetchKeyHint: '设置 Webscope 专用密钥后，抓取请求将发送至 DeepSeek 官方接口。留空时沿用 DSH 的抓取地址和凭据。',
        customKeyHint: '此密钥仅用于上方填写的 POST 地址。', keyNoEndpoint: '请输入有效的 POST 地址，再配置该地址的密钥。',
        keyReferenceUnavailable: '请在安全的浏览器环境中打开此设置页，再配置密钥。',
        configured: '已配置密钥', inheritedKey: '已通过环境变量配置密钥', keyLoading: '正在读取密钥状态…',
        keyUnavailable: '暂时无法读取密钥状态。', keyReadOnly: '此密钥为只读。',
        clearKey: '清除已保存的密钥', undoClear: '撤销清除', discardKey: '放弃密钥改动',
        keyClearing: '保存设置时将清除已保存的密钥。',
        customKeyClearing: '清除已保存的密钥后，此接口需要新的密钥。如果环境变量已提供密钥，将继续使用该密钥。',
        keyFailed: '未能保存此密钥更改，请重试。', retryKeyStatus: '重新读取密钥状态',
        advanced: '本机抓取与原版工具', browserMode: '浏览器模式',
        browser_auto: '自动', browser_always: '始终使用浏览器', browser_never: '从不使用浏览器',
        browserHint_auto: '网页需要 JavaScript 时，Firecrawl 可尝试启动浏览器。',
        browserHint_always: '每次都用本机浏览器渲染页面。浏览器渲染失败时，本次抓取失败。',
        browserHint_never: '抓取网页时不启动浏览器。',
        browserPath: '浏览器可执行文件路径', pathPlaceholder: '自动查找 Chromium 系浏览器',
        invalidPath: '请输入本机 .exe 文件的 Windows 绝对路径。',
        disableOriginalSearch: '禁用原版', disableOriginalFetch: '禁用原版',
        loading: '正在读取设置…', unavailable: '暂时无法读取 Webscope 设置。', readOnly: '这些设置为只读。',
        retrySettings: '重新读取设置',
        unsaved: '有未保存的更改', save: '保存设置', saving: '正在保存…', saved: '设置已保存',
        fixFields: '请检查标记的字段，再保存设置。', keyStatusBlocked: '请检查密钥状态，再保存设置。',
        fixBrowserPath: '请展开「本机抓取与原版工具」，修正浏览器路径。',
        hiddenDrafts: '其他模式或地址的改动仍保留，切换回去即可继续编辑。',
        configFailed: '未能保存设置，改动仍保留在此处。',
        failed: '未能保存密钥更改，改动仍保留在此处。',
        partial: '部分更改已保存。重试可保存其余更改。',
        conflict: '设置已在别处更改。载入已保存的设置会放弃当前改动，可重新编辑。',
        partialConflict: '部分密钥已保存。设置已在别处更改，载入已保存的设置后可重新编辑。',
        reload: '载入已保存的设置',
      },
    }

    const css = `
      .webscope-settings {
        /* Size the container explicitly in the host's centered flex column. */
        inline-size:100%; max-inline-size:660px; margin-inline:auto;
        container:webscope-settings / inline-size;
        --ws-surface:var(--dsw-alias-bg-layer-1); --ws-inset:var(--dsw-alias-bg-module-platform);
        --ws-line:var(--dsw-alias-border-l1); --ws-control:var(--dsw-alias-border-l3);
        --ws-text:var(--dsw-alias-label-primary); --ws-muted:var(--dsw-alias-label-secondary);
        --ws-accent:var(--dsw-alias-brand-primary); --ws-radius:var(--dsw-radius-md, 8px);
        color:var(--ws-text); font-size:14px; line-height:1.55;
      }
      .webscope-settings *, .webscope-settings *::before, .webscope-settings *::after { box-sizing:border-box; }
      .webscope-card { border:1px solid var(--ws-line); border-radius:12px; background:var(--ws-surface); }
      .webscope-card > :is(header,section,details,footer) { padding:16px 20px; }
      .webscope-card > :is(section,details,footer) { border-top:1px solid var(--ws-line); }
      .webscope-card :is(h2,h3,p) { margin:0; }
      .webscope-card h2 { font-size:17px; line-height:1.4; font-weight:650; }
      .webscope-card h3 { font-size:14px; font-weight:600; }
      .webscope-tool-row { display:grid; grid-template-columns:minmax(0, 1fr) minmax(160px, 200px); align-items:center; gap:12px; }
      .webscope-tool-name { display:block; color:var(--ws-muted); font:12px/1.5 var(--dsw-font-family-code, monospace); overflow-wrap:anywhere; }
      .webscope-hint { color:var(--ws-muted); font-size:12px; line-height:1.55; overflow-wrap:anywhere; }
      .webscope-card section > .webscope-hint { margin-top:8px; }
      .webscope-fields { display:grid; gap:10px; margin-top:12px; padding:12px; border-radius:var(--ws-radius); background:var(--ws-inset); }
      .webscope-card label { display:block; margin-bottom:4px; font-size:12px; font-weight:600; }
      .webscope-card :is(input:not([type=checkbox]),select) {
        display:block; width:100%; min-width:0; min-height:36px; padding:6px 9px;
        border:1px solid var(--ws-control); border-radius:var(--ws-radius); background:var(--ws-surface);
        color:var(--ws-text); font:inherit; font-size:13px;
      }
      .webscope-card select { appearance:auto; }
      .webscope-card input::placeholder { color:var(--ws-muted); opacity:.82; }
      .webscope-field .webscope-hint { margin-top:4px; }
      .webscope-card :is(input,select,button,summary):focus-visible {
        outline:2px solid var(--dsw-focus-ring-color, var(--ws-accent)); outline-offset:3px;
      }
      .webscope-card summary { width:fit-content; font-size:13px; cursor:pointer; }
      .webscope-toggles { display:grid; gap:6px; margin-top:12px; }
      .webscope-card .webscope-toggle { display:flex; align-items:center; gap:8px; width:fit-content; min-height:28px; margin:0; font-weight:400; cursor:pointer; }
      .webscope-toggle input { width:15px; height:15px; margin:0; accent-color:var(--ws-accent); }
      .webscope-key-row { display:flex; align-items:center; gap:8px; }
      .webscope-card footer { display:flex; align-items:center; flex-wrap:wrap; gap:8px 12px; }
      .webscope-hidden-drafts { display:block; color:var(--ws-muted); }
      .webscope-card button {
        min-height:36px; padding:6px 14px; border:1px solid transparent; border-radius:var(--ws-radius);
        background:var(--ws-accent); color:var(--dsw-alias-label-primary-foreground); font:inherit;
        font-size:13px; font-weight:600; white-space:nowrap; cursor:pointer;
      }
      .webscope-card .webscope-secondary { border-color:var(--ws-control); background:var(--ws-surface); color:var(--ws-text); }
      .webscope-card button:disabled { border-color:var(--ws-line); background:var(--ws-inset); color:var(--ws-muted); cursor:default; }
      .webscope-card .webscope-error { color:var(--dsw-alias-label-error); }
      .webscope-card [aria-invalid='true'] { border-color:var(--dsw-alias-label-error); }
      @container webscope-settings (max-width:440px) {
        .webscope-card > :is(header,section,details,footer) { padding:14px; }
        .webscope-tool-row { grid-template-columns:minmax(0, 1fr); gap:6px; }
        .webscope-key-row { flex-wrap:wrap; }
      }
    `

    async function writeKeys(credentials, edits, onSaved) {
      const failed = []
      for (const [ref, value] of edits) {
        try {
          const result = value === null ? await credentials.unset(ref) : await credentials.set(ref, value.trim())
          if (result.ok) {
            onSaved(ref)
            continue
          }
        } catch {
          // A refused or interrupted write leaves this draft available for retry.
        }
        failed.push(ref)
      }
      return failed
    }

    function KeyField({ id, t, label, placeholder, hint, info, status, value, disabled,
      custom, invalid, failed, edit, retry }) {
      const clearing = value === null
      const inherited = isInherited(info)
      const configured = info?.configured
      const state = {
        noEndpoint: 'keyNoEndpoint', referenceUnavailable: 'keyReferenceUnavailable',
        loading: 'keyLoading', unavailable: 'keyUnavailable',
      }[status] ?? (clearing ? (custom ? 'customKeyClearing' : 'keyClearing')
        : info?.writable === false ? 'keyReadOnly' : null)
      const error = failed ? 'keyFailed' : invalid ? 'requiredKey' : null
      const describedBy = [`${id}-hint`, `${id}-state`, error && `${id}-error`].filter(Boolean).join(' ')
      const clearSaved = configured && !inherited && info.writable && status === 'ready'
      const discardEdit = value !== undefined && !clearing && (status !== 'ready' || !info?.writable)
      return h('div', { className: 'webscope-field' },
        h('label', { htmlFor: id }, t(label)),
        h('div', { className: 'webscope-key-row' },
          h('input', {
            id, type: 'password', autoComplete: 'new-password', spellCheck: false, value: value ?? '',
            placeholder: configured || clearing ? undefined : t(placeholder),
            disabled: disabled || status !== 'ready' || !info?.writable || clearing,
            'aria-describedby': describedBy, 'aria-invalid': Boolean(error) || undefined,
            onChange: event => edit(event.target.value),
          }),
          clearing || clearSaved || discardEdit ? h('button', {
            type: 'button', className: 'webscope-secondary', disabled,
            onClick: () => edit(clearing || discardEdit ? '' : null),
          }, t(clearing ? 'undoClear' : discardEdit ? 'discardKey' : 'clearKey')) : null,
          status === 'unavailable' ? h('button', {
            type: 'button', className: 'webscope-secondary', disabled, onClick: retry,
          }, t('retryKeyStatus')) : null,
        ),
        h('p', { id: `${id}-hint`, className: 'webscope-hint' }, t(hint)),
        h('p', { id: `${id}-state`, className: 'webscope-hint', role: 'status', hidden: !state && !configured },
          [configured && t(inherited ? 'inheritedKey' : 'configured'), state && t(state)].filter(Boolean).join(' · ')),
        error ? h('p', { id: `${id}-error`, className: 'webscope-hint webscope-error' }, t(error)) : null,
      )
    }

    function WebscopeSettings({ form, credentials, subscribeCredentials, t }) {
      const snapshot = React.useSyncExternalStore(form.subscribe, form.getSnapshot)
      const id = React.useId()
      const [draft, setDraft] = React.useState({})
      const [keys, setKeys] = React.useState({})
      const [keyState, setKeyState] = React.useState({ status: 'loading', byRef: {} })
      const [keyFailures, setKeyFailures] = React.useState([])
      const [saving, setSaving] = React.useState(false)
      const [feedback, setFeedback] = React.useState(null)
      const [retrying, setRetrying] = React.useState(false)
      const inFlight = React.useRef(false)
      const readSequence = React.useRef(0)
      const currentRefs = React.useRef(null)
      const saved = getSaved(snapshot)
      const value = key => draft[key]?.value ?? saved[key]
      const endpoint = kind => value(`${kind}Mode`) === 'custom' ? customEndpoint(value(`${kind}Url`)) : ''
      const searchEndpoint = endpoint('search')
      const fetchEndpoint = endpoint('fetch')
      const searchReference = useCustomReference(tools.search.custom, searchEndpoint)
      const fetchReference = useCustomReference(tools.fetch.custom, fetchEndpoint)
      const observedRefs = React.useMemo(() => [...deepSeekRefs, searchReference.ref, fetchReference.ref].filter(Boolean),
        [searchReference.ref, fetchReference.ref])
      const credentialStatus = keyState.refs === observedRefs ? keyState.status : 'loading'
      const knownKeys = keyState.refs === observedRefs ? keyState.byRef : {}

      const refreshKeys = React.useCallback(async () => {
        if (currentRefs.current !== observedRefs) return
        const sequence = ++readSequence.current
        try {
          const result = await credentials.describe(observedRefs)
          if (result.ok && sequence === readSequence.current) {
            const byRef = Object.fromEntries(observedRefs.map(ref => {
              const info = result.value[ref]
              return [ref, { configured: info.configured, writable: info.writable, source: info.source }]
            }))
            setKeyState({ refs: observedRefs, status: 'ready', byRef })
            return
          }
        } catch {
          // Keep known metadata for the same references while reporting the failure.
        }
        if (sequence === readSequence.current) setKeyState(previous => ({
          refs: observedRefs, status: 'unavailable', byRef: previous.refs === observedRefs ? previous.byRef : {},
        }))
      }, [credentials, observedRefs])

      React.useEffect(() => {
        currentRefs.current = observedRefs
        const off = subscribeCredentials(observedRefs, refreshKeys)
        void refreshKeys()
        return () => {
          currentRefs.current = null
          readSequence.current++
          off()
        }
      }, [observedRefs, refreshKeys, subscribeCredentials])

      const edits = Object.entries(draft).filter(([key, field]) => normalizeField(key, field.value) !== saved[key])
      const pending = edits.filter(([key]) => {
        const routeField = /^(search|fetch)(Protocol|Url)$/.exec(key)
        return !routeField || value(`${routeField[1]}Mode`) === 'custom'
      })
      const conflict = pending.some(([key, field]) => field.base !== saved[key])
      const routes = Object.fromEntries(Object.entries({ search: searchReference, fetch: fetchReference }).map(([kind, reference]) => {
        const mode = value(`${kind}Mode`)
        const url = value(`${kind}Url`)
        const address = kind === 'search' ? searchEndpoint : fetchEndpoint
        const activatesRoute = mode === 'custom' && (saved[`${kind}Mode`] !== 'custom' || customEndpoint(saved[`${kind}Url`]) !== address)
        const ref = reference.ref
        const keyReady = credentialStatus === 'ready' && Boolean(keys[ref] || (knownKeys[ref]?.configured && keys[ref] !== null))
        return [kind, {
          mode, url, protocol: value(`${kind}Protocol`), reference, activatesRoute,
          invalidUrl: mode === 'custom' && !address && pending.some(([key]) => key.startsWith(kind)),
          missingKey: activatesRoute && credentialStatus === 'ready' && reference.status === 'ready' && !keyReady,
          needsKeyStatus: activatesRoute && Boolean(address) && (reference.status !== 'ready' || credentialStatus !== 'ready'),
        }]
      }))
      const activeRefs = Object.entries(routes).map(([kind, route]) =>
        route.mode === 'custom' ? route.reference.ref : usesDeepSeek(route.mode) ? tools[kind].deepseek : undefined)
      const keyEdits = Object.entries(keys).filter(([ref]) => activeRefs.includes(ref))
      const hiddenDrafts = pending.length < edits.length || keyEdits.length < Object.keys(keys).length
      const invalidPath = !pathPattern.test(value('browserPath').trim())
      const ready = snapshot.status === 'ready'
      const editable = ready && snapshot.writable && !saving
      const blockedKeys = keyEdits.some(([ref, key]) => credentialStatus !== 'ready'
        || (key !== null && !knownKeys[ref]?.writable)
        || (key === null && knownKeys[ref]?.configured && !isInherited(knownKeys[ref]) && !knownKeys[ref]?.writable))
        || Object.values(routes).some(route => route.needsKeyStatus)
      const invalidRoute = Object.values(routes).some(route => route.invalidUrl || route.missingKey)
      const dirty = pending.length > 0 || keyEdits.length > 0
      const canSave = editable && dirty && !conflict && !invalidPath && !blockedKeys && !invalidRoute

      React.useEffect(() => {
        if (!ready || saving || edits.length === Object.keys(draft).length) return
        setDraft(current => current === draft ? Object.fromEntries(edits) : current)
      }, [ready, saving, draft, edits.length])

      function edit(key, newValue) {
        if (!editable || inFlight.current) return
        setFeedback(null)
        setDraft(previous => {
          const fields = { ...previous }
          if (normalizeField(key, newValue) === saved[key]) delete fields[key]
          else fields[key] = { value: newValue, base: previous[key]?.base ?? saved[key] }
          return fields
        })
      }

      function editKey(ref, newValue) {
        if (!editable || inFlight.current) return
        setFeedback(null)
        setKeyFailures(previous => previous.filter(key => key !== ref))
        setKeys(previous => {
          const staged = { ...previous }
          if (newValue !== null && !newValue.trim()) delete staged[ref]
          else staged[ref] = newValue
          return staged
        })
      }

      async function save(event) {
        event.preventDefault()
        if (!canSave || inFlight.current) return
        // Use the revision for the state the user saw. A refusal refreshes
        // the form and leaves the drafts to be compared against its new values.
        inFlight.current = true
        setSaving(true)
        setFeedback(null)
        const attempted = new Set()
        const activating = new Set(Object.values(routes).filter(route => route.activatesRoute).map(route => route.reference.ref))
        let committed = false
        let failed = []
        function acceptKey(ref) {
          committed = true
          setKeys(previous => {
            const remaining = { ...previous }
            delete remaining[ref]
            return remaining
          })
        }
        try {
          // Install a staged key for a new address before making that route active.
          const required = keyEdits.filter(([ref]) => activating.has(ref))
          if (required.length) {
            required.forEach(([ref]) => attempted.add(ref))
            failed = await writeKeys(credentials, required, acceptKey)
            if (failed.length) {
              setFeedback(committed ? 'partial' : 'failed')
              return
            }
          }
          if (pending.length) {
            const ops = pending.map(([key, { value }]) => ({ op: 'set', path: [key], value: normalizeField(key, value) }))
            let accepted
            try {
              accepted = await form.mutate(ops, snapshot.revision)
            } catch {
              accepted = false
            }
            if (!accepted) {
              setFeedback(committed ? 'partial' : 'configFailed')
              return
            }
            committed = true
            setDraft(previous => {
              const remaining = { ...previous }
              for (const [key] of pending) delete remaining[key]
              return remaining
            })
          }
          const remaining = keyEdits.filter(([ref]) => !activating.has(ref))
          if (remaining.length) {
            remaining.forEach(([ref]) => attempted.add(ref))
            failed = await writeKeys(credentials, remaining, acceptKey)
          }
          setFeedback(failed.length === 0 ? 'saved' : committed ? 'partial' : 'failed')
        } finally {
          if (attempted.size) await refreshKeys()
          setKeyFailures(previous => [...previous.filter(ref => !attempted.has(ref)), ...failed])
          inFlight.current = false
          setSaving(false)
        }
      }

      function keyField(kind, type, invalid = false) {
        const custom = type === 'custom'
        const reference = routes[kind].reference
        const ref = custom ? reference.ref : tools[kind].deepseek
        const status = !custom || reference.status === 'ready' ? credentialStatus
          : reference.status === 'unavailable' ? 'referenceUnavailable' : reference.status
        return h(KeyField, {
          key: ref ?? status, id: `${id}-${kind}-${type}-key`, t, label: custom ? 'key' : 'deepseekKey',
          placeholder: custom ? 'enterKey' : `${kind}KeyDefault`, hint: custom ? 'customKeyHint' : `${kind}KeyHint`,
          info: knownKeys[ref], status, value: keys[ref], disabled: !editable, custom,
          invalid, failed: keyFailures.includes(ref), edit: newValue => editKey(ref, newValue), retry: refreshKeys,
        })
      }

      function toolSection(kind) {
        const { mode, protocol, url, invalidUrl, missingKey } = routes[kind]
        const heading = `${id}-${kind}-title`
        const hint = `${id}-${kind}-hint`
        const formatHint = `${id}-fetch-formats`
        const remoteFetch = kind === 'fetch' && mode !== 'local'
        const protocolId = `${id}-${kind}-protocol`
        const urlId = `${id}-${kind}-url`
        return h('section', { key: kind, 'aria-labelledby': heading },
          h('div', { className: 'webscope-tool-row' },
            h('h3', { id: heading }, t(kind), h('code', { className: 'webscope-tool-name' }, `webscope_${kind}`)),
            h('select', {
              id: `${id}-${kind}-mode`, value: mode, disabled: !editable,
              'aria-label': t(`${kind}Mode`), 'aria-describedby': remoteFetch ? `${hint} ${formatHint}` : hint,
              onChange: event => edit(`${kind}Mode`, event.target.value),
            }, ...tools[kind].modes.map(option => h('option', { key: option, value: option }, t(option)))),
          ),
          h('p', { id: hint, className: 'webscope-hint' }, t(`${kind}_${mode}`)),
          remoteFetch ? h('p', { id: formatHint, className: 'webscope-hint' }, t('fetchFormats')) : null,
          usesDeepSeek(mode) ? h('div', { className: 'webscope-fields' }, keyField(kind, 'deepseek')) : null,
          mode === 'custom' ? h('div', { className: 'webscope-fields' },
            h('div', { className: 'webscope-field' },
              h('label', { htmlFor: protocolId }, t('protocol')),
              h('select', {
                id: protocolId, value: protocol, disabled: !editable,
                'aria-describedby': protocol === 'deepseek' ? undefined : `${protocolId}-hint`,
                onChange: event => edit(`${kind}Protocol`, event.target.value),
              }, ...protocols.map(option => h('option', { key: option, value: option }, t(option === 'deepseek' ? `${kind}Compatibility` : option)))),
              protocol === 'deepseek' ? null : h('p', { id: `${protocolId}-hint`, className: 'webscope-hint' }, t('protocolHint')),
            ),
            h('div', { className: 'webscope-field' },
              h('label', { htmlFor: urlId }, t('url')),
              h('input', {
                id: urlId, type: 'url', value: url, spellCheck: false, disabled: !editable,
                placeholder: `https://api.example.com/v1/${protocol === 'deepseek' ? `tools/${kind}` : protocol}`,
                'aria-invalid': invalidUrl || undefined, 'aria-describedby': invalidUrl ? `${urlId}-error` : undefined,
                onChange: event => edit(`${kind}Url`, event.target.value),
              }),
              invalidUrl ? h('p', { id: `${urlId}-error`, className: 'webscope-hint webscope-error' }, t('invalidUrl')) : null,
            ),
            keyField(kind, 'custom', missingKey),
          ) : null,
        )
      }

      const browserMode = value('browserMode')
      const validation = invalidPath ? 'fixBrowserPath' : invalidRoute ? 'fixFields' : blockedKeys ? 'keyStatusBlocked' : null
      const status = !ready ? (snapshot.status === 'loading' || retrying ? 'loading' : 'unavailable')
        : !snapshot.writable ? 'readOnly' : conflict ? (feedback === 'partial' ? 'partialConflict' : 'conflict')
          : feedback ?? (dirty ? validation ?? 'unsaved' : '')
      const statusError = ['failed', 'partial', 'configFailed', 'conflict', 'partialConflict',
        'fixBrowserPath', 'fixFields', 'keyStatusBlocked'].includes(status)
      return h('div', { className: 'webscope-settings' },
        h('style', null, css),
        h('form', { className: 'webscope-card', autoComplete: 'off', noValidate: true, 'aria-labelledby': `${id}-title`, onSubmit: save },
          h('header', null, h('h2', { id: `${id}-title` }, t('title'))),
          ready ? Object.keys(tools).map(toolSection) : null,
          ready ? h('details', null,
            h('summary', null, t('advanced')),
            h('div', { className: 'webscope-fields' },
              h('div', { className: 'webscope-field' },
                h('label', { htmlFor: `${id}-browser-mode` }, t('browserMode')),
                h('select', {
                  id: `${id}-browser-mode`, value: browserMode, disabled: !editable, 'aria-describedby': `${id}-browser-hint`,
                  onChange: event => edit('browserMode', event.target.value),
                }, ...browserModes.map(mode => h('option', { key: mode, value: mode }, t(`browser_${mode}`)))),
                h('p', { id: `${id}-browser-hint`, className: 'webscope-hint' }, t(`browserHint_${browserMode}`)),
              ),
              h('div', { className: 'webscope-field' },
                h('label', { htmlFor: `${id}-browser-path` }, t('browserPath')),
                h('input', {
                  id: `${id}-browser-path`, type: 'text', value: value('browserPath'), spellCheck: false,
                  disabled: !editable, placeholder: t('pathPlaceholder'), 'aria-invalid': invalidPath || undefined,
                  'aria-describedby': invalidPath ? `${id}-browser-path-error` : undefined,
                  onChange: event => edit('browserPath', event.target.value),
                }),
                invalidPath ? h('p', { id: `${id}-browser-path-error`, className: 'webscope-hint webscope-error' }, t('invalidPath')) : null,
              ),
            ),
            h('div', { className: 'webscope-toggles' },
              ...[['disableOriginalSearch', 'web_search'], ['disableOriginalFetch', 'web_fetch']].map(([key, name]) =>
                h('label', { key, className: 'webscope-toggle' },
                  h('input', {
                    type: 'checkbox', checked: value(key), disabled: !editable,
                    onChange: event => edit(key, event.target.checked),
                  }), h('span', null, t(key), ' ', h('code', null, name)),
                )),
            ),
          ) : null,
          h('footer', null,
            ready ? h('button', { type: 'submit', disabled: !canSave }, t(saving ? 'saving' : 'save')) : null,
            snapshot.status === 'unavailable' ? h('button', {
              type: 'button', className: 'webscope-secondary', disabled: retrying,
              onClick: async () => {
                setRetrying(true)
                try { await form.retry() } finally { setRetrying(false) }
              },
            }, t('retrySettings')) : null,
            conflict ? h('button', {
              type: 'button', className: 'webscope-secondary', disabled: saving,
              onClick: () => { setDraft({}); setKeys({}); setKeyFailures([]); setFeedback(null) },
            }, t('reload')) : null,
            h('p', { className: `webscope-hint${statusError ? ' webscope-error' : ''}`, role: 'status' },
              status ? t(status) : '', hiddenDrafts ? h('span', { className: 'webscope-hidden-drafts' }, t('hiddenDrafts')) : null),
          ),
        ),
      )
    }

    // DSH 0.3 needs dotted keys; 0.4 also accepts them on unversioned builds.
    const version = window.__DSH_BOOT__?.release?.version
    const legacy = !version || /^v?0\.3\./.test(version)
    const services = legacy ? ['remote.credentials', 'remote.settings'] : ['remote:credentials', 'remote:settings']
    return {
      inject: ['slots', 'locale', 'configForms', 'remote', ...services],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(locale, copy), 'Webscope settings locale')
        const config = ctx.configForms.get(namespace)
        const mirror = ctx.configForms.describe()
        let disposed = false
        let recovery
        const missing = () => config.getSnapshot().status === 'unavailable'
          && !mirror.getSnapshot().view?.namespaces.some(row => row.ns === namespace)
        function retry() {
          if (disposed || !missing()) return
          recovery ??= Promise.resolve().then(async () => {
            if (disposed || !missing()) return
            const result = await ctx.remote.settings.describe()
            if (disposed || !result.ok || !missing()) return
            // Keep the shared mirror and its revisioned form as the source of settings.
            const row = result.value.namespaces.find(candidate => candidate.ns === namespace)
            if (row) mirror.acceptView(row)
          }).catch(() => {
            // The form still shows its unavailable state and offers a retry.
          }).finally(() => { recovery = undefined })
          return recovery
        }
        ctx.effect(() => {
          let unavailable = false
          const observe = () => {
            const wasUnavailable = unavailable
            unavailable = missing()
            if (unavailable && !wasUnavailable) void retry()
          }
          const unsubscribe = config.subscribe(observe)
          observe()
          return () => { disposed = true; unsubscribe() }
        }, 'Recover missing Webscope settings')
        const form = {
          subscribe: listener => config.subscribe(listener),
          getSnapshot: () => config.getSnapshot(),
          mutate: (ops, revision) => config.mutate(ops, revision),
          retry,
        }
        const credentials = {
          describe: refs => ctx.remote.credentials.describe(refs),
          set: (ref, value) => ctx.remote.credentials.set(ref, value),
          unset: ref => ctx.remote.credentials.unset(ref),
        }
        const subscribeCredentials = (refs, refresh) => {
          const offUpdate = ctx.remote.$on('credentials/reference-updated', ref => { if (refs.includes(ref)) void refresh() })
          const offReset = ctx.on('connection/reset', () => { void refresh() })
          return () => { offUpdate(); offReset() }
        }
        ctx.effect(() => ctx.slots.inject(slot, () => ctx.slots.register({
          name: slot, id: bundle, key: bundle, locale,
        }, props => props.view === 'page' ? h(WebscopeSettings, { form, credentials, subscribeCredentials, t: props.t }) : null)), 'Webscope settings')
      },
    }
  },
})
