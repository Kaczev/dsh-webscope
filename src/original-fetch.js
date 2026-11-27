const TOOL_NAME = 'web_fetch'

export function controlOriginalFetch(ctx, config) {
  const isDisabled = () => {
    const setting = config.disableOriginalFetch
    return (typeof setting?.get === 'function' ? setting.get() : setting) !== false
  }

  // Guard agentless calls and any previously admitted call at dispatch time.
  ctx.tools.guard(({ name }) => name === TOOL_NAME && isDisabled()
    ? 'The original web_fetch tool is disabled in Webscope settings.'
    : undefined)

  const masks = new Map()
  let synchronizing = false
  let disposed = false

  function release(agent) {
    const dispose = masks.get(agent)
    masks.delete(agent)
    return dispose?.()
  }

  function sync() {
    // Both adding and removing a restriction emit tools/change synchronously.
    if (disposed || synchronizing) return
    synchronizing = true
    try {
      if (!isDisabled()) {
        for (const agent of masks.keys()) release(agent)
        return
      }
      for (const agent of ctx.agents.list()) {
        if (masks.has(agent) || !ctx.tools.get(TOOL_NAME, agent)) continue
        try {
          masks.set(agent, agent.ctx.tools.restrict({ deny: [TOOL_NAME] }))
        } catch (error) {
          // DSH cannot mask tools registered directly on an agent. The guard still applies.
          if (!(error instanceof Error) || !error.message.startsWith('tools.restrict() names unknown global tool')) throw error
        }
      }
    } finally {
      synchronizing = false
    }
  }

  ctx.effect(() => async () => {
    disposed = true
    await Promise.all([...masks.keys()].map(release))
  }, 'Webscope original fetch restrictions')
  ctx.on('agent/created', sync)
  ctx.on('agent/disposed', ({ agent }) => release(agent))
  ctx.on('tools/change', sync)
  ctx.on('loader/volatile-update', paths => {
    if (paths.some(([key]) => key === 'disableOriginalFetch')) sync()
  })
  sync()
}
