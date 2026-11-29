window.__ModuleLoader__.load({
  id: 'dsh-webscope',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const bundle = 'dsh-webscope'
    const namespace = 'webscope-fetch'
    const locale = 'settings.webscope'
    const slot = 'plugins.bundle.config'
    const modes = ['auto', 'always', 'never']
    // Match the Host schema. Only the Host can check whether the file exists.
    const pathPattern = /^(?:[a-z]:[\\/](?:[^<>:"/\\|?*\x00-\x1f]+[\\/])*[^<>:"/\\|?*\x00-\x1f]+\.exe)?$(?![\s\S])/i
    const normalizeField = (key, value) => key === 'browserPath' ? value.trim() : value
    const copy = {
      en: {
        title: 'Web fetching',
        disableOriginalFetch: 'Disable built-in web_fetch',
        disableOriginalFetchHint: 'When on, DSH hides the built-in tool and blocks calls to it. Turn off and save to restore it.',
        intro: 'Choose how Firecrawl Local uses Chromium to read web pages.',
        mode: 'Browser mode',
        auto: 'Auto (recommended)',
        always: 'Always use browser',
        never: 'Never use browser',
        autoHint: 'Try fetching without a browser first. Firecrawl can open a browser if the page needs JavaScript.',
        alwaysHint: 'Render each page in a local browser. The fetch fails if browser rendering is unavailable.',
        neverHint: 'Fetch without launching a browser.',
        path: 'Browser executable path',
        pathHint: 'Use Chrome or another Chromium browser installed on the DSH host. Leave blank for automatic discovery. Firecrawl does not download a browser.',
        pathIgnored: 'This path is ignored in Never mode.',
        invalidPath: 'Enter an absolute Windows path to a local .exe file.',
        loading: 'Loading settings…',
        unavailable: 'Browser settings are unavailable.',
        readOnly: 'These settings are read-only.',
        unchanged: 'No changes',
        unsaved: 'Unsaved changes',
        save: 'Save settings',
        saving: 'Saving…',
        saved: 'Settings saved',
        failed: 'Could not save. Your changes are still here. Try again.',
        conflict: 'A setting you edited has changed elsewhere. Load the saved settings before editing again.',
        reload: 'Load saved settings',
      },
      zh: {
        title: '网页抓取',
        disableOriginalFetch: '禁用原版 web_fetch',
        disableOriginalFetchHint: '开启时，DSH 会隐藏原版工具并拦截调用。关闭并保存可恢复原版工具。',
        intro: '设置 Firecrawl Local 如何使用 Chromium 浏览器读取网页。',
        mode: '浏览器模式',
        auto: '自动（推荐）',
        always: '始终使用浏览器',
        never: '从不使用浏览器',
        autoHint: '先尝试不使用浏览器抓取。页面需要 JavaScript 时，Firecrawl 可尝试启动浏览器。',
        alwaysHint: '每次都用本机浏览器渲染页面。浏览器无法渲染时，本次抓取失败。',
        neverHint: '抓取网页时不启动浏览器。',
        path: '浏览器可执行文件路径',
        pathHint: '填写 DSH 主机上已安装的 Chrome 或其他 Chromium 系浏览器。留空时自动查找，Firecrawl 不会下载浏览器。',
        pathIgnored: '从不使用浏览器时，此路径不生效。',
        invalidPath: '请输入本机 .exe 文件的 Windows 绝对路径。',
        loading: '正在读取设置…',
        unavailable: '暂时无法读取浏览器设置。',
        readOnly: '这些设置为只读。',
        unchanged: '设置尚未更改',
        unsaved: '有未保存的更改',
        save: '保存设置',
        saving: '正在保存…',
        saved: '设置已保存',
        failed: '保存失败，改动仍保留在此处，可以重试。',
        conflict: '你编辑的一项设置已在别处更改。请载入已保存的设置，再重新编辑。',
        reload: '载入已保存的设置',
      },
    }
    const css = `
      .webscope-settings { padding:24px; border:1px solid var(--dsw-alias-border-l1); border-radius:12px; background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-primary); }
      .webscope-settings h2 { margin:0; font-size:18px; line-height:1.35; font-weight:600; }
      .webscope-settings .webscope-intro { max-width:62ch; margin:8px 0 24px; color:var(--dsw-alias-label-secondary); }
      .webscope-settings .webscope-field + .webscope-field { margin-top:20px; }
      .webscope-settings label { display:block; margin-bottom:6px; font-size:13px; font-weight:500; }
      .webscope-settings select,.webscope-settings input { box-sizing:border-box; display:block; width:100%; min-height:40px; border:1px solid var(--dsw-alias-border-l2); border-radius:8px; padding:8px 12px; background:var(--dsw-alias-bg-layer-1); color:inherit; font:inherit; }
      .webscope-settings select { appearance:auto; }
      .webscope-settings input::placeholder { color:var(--dsw-alias-label-secondary); opacity:.8; }
      .webscope-settings .webscope-switch-field { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; padding-top:16px; border-top:1px solid var(--dsw-alias-border-l1); }
      .webscope-settings .webscope-switch-field label { margin-bottom:0; cursor:pointer; }
      .webscope-settings .webscope-switch { appearance:none; position:relative; flex:none; width:38px; min-height:0; height:22px; margin:0; padding:0; border-radius:999px; border-color:var(--dsw-alias-label-secondary); cursor:pointer; }
      .webscope-settings .webscope-switch::before { content:''; position:absolute; top:3px; left:3px; width:14px; height:14px; border-radius:50%; background:var(--dsw-alias-label-secondary); }
      .webscope-settings .webscope-switch:checked { background:var(--dsw-alias-label-primary); border-color:var(--dsw-alias-label-primary); }
      .webscope-settings .webscope-switch:checked::before { left:19px; background:var(--dsw-alias-label-primary-foreground); }
      .webscope-settings .webscope-switch:disabled { opacity:.45; cursor:default; }
      @media (forced-colors:active) { .webscope-settings .webscope-switch { appearance:auto; } .webscope-settings .webscope-switch::before { content:none; } }
      .webscope-settings :is(select,input,button):focus-visible { outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary)); outline-offset:2px; }
      .webscope-settings .webscope-hint,.webscope-settings .webscope-status { margin:6px 0 0; color:var(--dsw-alias-label-secondary); font-size:12px; line-height:1.5; overflow-wrap:anywhere; }
      .webscope-settings .webscope-error { color:var(--dsw-alias-label-error); }
      .webscope-settings input[aria-invalid='true'] { border-color:var(--dsw-alias-label-error); }
      .webscope-settings .webscope-actions { display:flex; align-items:center; flex-wrap:wrap; gap:8px 12px; margin-top:24px; padding-top:16px; border-top:1px solid var(--dsw-alias-border-l1); }
      .webscope-settings .webscope-status { margin:0; }
      .webscope-settings button { min-height:36px; border:1px solid transparent; border-radius:8px; padding:7px 14px; font:inherit; font-size:13px; font-weight:600; cursor:pointer; background:var(--dsw-alias-label-primary); color:var(--dsw-alias-label-primary-foreground); }
      .webscope-settings button:disabled { opacity:.45; cursor:default; }
      .webscope-settings .webscope-reset { background:transparent; color:inherit; border-color:var(--dsw-alias-border-l2); }
      @media (max-width:520px) { .webscope-settings { padding:20px 16px; } .webscope-settings .webscope-actions { align-items:flex-start; flex-direction:column; } }
    `

    function BrowserSettings({ form, t }) {
      const snapshot = React.useSyncExternalStore(form.subscribe, form.getSnapshot)
      const id = React.useId()
      const [draft, setDraft] = React.useState(null)
      const [saving, setSaving] = React.useState(false)
      const [feedback, setFeedback] = React.useState(null)
      const inFlight = React.useRef(false)
      const saved = {
        browserMode: snapshot.value?.browserMode ?? 'auto',
        browserPath: snapshot.value?.browserPath ?? '',
        disableOriginalFetch: snapshot.value?.disableOriginalFetch ?? true,
      }
      const disableOriginalFetch = draft?.fields.disableOriginalFetch?.value ?? saved.disableOriginalFetch
      const browserMode = draft?.fields.browserMode?.value ?? saved.browserMode
      const browserPath = draft?.fields.browserPath?.value ?? saved.browserPath
      const invalidPath = !pathPattern.test(browserPath.trim())
      const edits = Object.entries(draft?.fields ?? {})
      const pending = edits.filter(([key, field]) => normalizeField(key, field.value) !== saved[key])
      const conflict = pending.some(([key, field]) => field.base !== saved[key])
      const ready = snapshot.status === 'ready'
      const editable = ready && snapshot.writable && !saving
      const canSave = editable && pending.length > 0 && !conflict && !invalidPath

      React.useEffect(() => {
        if (!ready || !draft || saving || pending.length === edits.length) return
        setDraft(current => current === draft ? { fields: Object.fromEntries(pending) } : current)
      }, [ready, draft, saving, pending.length, edits.length])

      function edit(key, value) {
        if (!editable || inFlight.current) return
        setFeedback(null)
        setDraft(previous => {
          const fields = { ...previous?.fields }
          if (normalizeField(key, value) === saved[key]) delete fields[key]
          else fields[key] = { value, base: previous?.fields[key]?.base ?? saved[key] }
          return Object.keys(fields).length ? { fields } : null
        })
      }

      async function save(event) {
        event.preventDefault()
        if (!canSave || inFlight.current) return
        inFlight.current = true
        setSaving(true)
        setFeedback(null)
        try {
          const ops = pending.map(([key, { value }]) => ({
            op: 'set', path: [key], value: normalizeField(key, value),
          }))
          if (await form.mutate(ops, snapshot.revision)) {
            setDraft(null)
            setFeedback('saved')
            return
          }
        } catch {
          // Keep the draft available on connection and write failures.
        } finally {
          inFlight.current = false
          setSaving(false)
        }
        setFeedback('failed')
      }

      const status = !snapshot.writable ? 'readOnly' : conflict ? 'conflict'
        : feedback ?? (pending.length ? 'unsaved' : 'unchanged')
      const statusClass = status === 'failed' || status === 'conflict' ? ' webscope-error' : ''
      return h('section', { className: 'webscope-settings', 'aria-labelledby': `${id}-title` },
        h('style', null, css),
        h('h2', { id: `${id}-title` }, t('title')),
        h('p', { className: 'webscope-intro' }, t('intro')),
        !ready ? h('p', { className: 'webscope-hint', role: 'status' }, t(snapshot.status === 'loading' ? 'loading' : 'unavailable'))
          : h('form', { onSubmit: save },
            h('div', { className: 'webscope-field' },
              h('label', { htmlFor: `${id}-mode` }, t('mode')),
              h('select', { id: `${id}-mode`, value: browserMode, disabled: !editable, 'aria-describedby': `${id}-mode-hint`,
                onChange: event => edit('browserMode', event.target.value) },
              ...modes.map(mode => h('option', { key: mode, value: mode }, t(mode)))),
              h('p', { id: `${id}-mode-hint`, className: 'webscope-hint' }, t(`${browserMode}Hint`)),
            ),
            h('div', { className: 'webscope-field' },
              h('label', { htmlFor: `${id}-path` }, t('path')),
              h('input', { id: `${id}-path`, value: browserPath, type: 'text', autoComplete: 'off', spellCheck: false,
                placeholder: String.raw`C:\Program Files\Google\Chrome\Application\chrome.exe`, disabled: !editable,
                'aria-describedby': `${id}-path-hint${invalidPath ? ` ${id}-path-error` : ''}`,
                'aria-invalid': invalidPath || undefined, onChange: event => edit('browserPath', event.target.value) }),
              h('p', { id: `${id}-path-hint`, className: 'webscope-hint' }, t(browserMode === 'never' ? 'pathIgnored' : 'pathHint')),
              invalidPath ? h('p', { id: `${id}-path-error`, className: 'webscope-hint webscope-error' }, t('invalidPath')) : null,
            ),
            h('div', { className: 'webscope-field webscope-switch-field' },
              h('div', null,
                h('label', { htmlFor: `${id}-original-fetch` }, t('disableOriginalFetch')),
                h('p', { id: `${id}-original-fetch-hint`, className: 'webscope-hint' }, t('disableOriginalFetchHint')),
              ),
              h('input', { id: `${id}-original-fetch`, className: 'webscope-switch', type: 'checkbox', role: 'switch',
                checked: disableOriginalFetch, disabled: !editable, 'aria-describedby': `${id}-original-fetch-hint`,
                onChange: event => edit('disableOriginalFetch', event.target.checked) }),
            ),
            h('div', { className: 'webscope-actions' },
              h('button', { type: 'submit', disabled: !canSave }, t(saving ? 'saving' : 'save')),
              conflict ? h('button', { type: 'button', className: 'webscope-reset', disabled: saving,
                onClick: () => { setDraft(null); setFeedback(null) } }, t('reload')) : null,
              h('p', { className: `webscope-status${statusClass}`, role: 'status' }, t(status)),
            ),
          ),
      )
    }

    return {
      inject: ['slots', 'locale', 'configForms'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(locale, copy), 'Webscope settings locale')
        const config = ctx.configForms.get(namespace)
        const form = {
          subscribe: listener => config.subscribe(listener),
          getSnapshot: () => config.getSnapshot(),
          mutate: (ops, revision) => config.mutate(ops, revision),
        }
        ctx.effect(() => ctx.slots.inject(slot, () => ctx.slots.register({
          name: slot, id: bundle, key: bundle, locale,
        }, props => props.view === 'page' ? h(BrowserSettings, { form, t: props.t }) : null)), 'Webscope browser settings')
      },
    }
  },
})
