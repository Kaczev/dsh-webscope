import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

const client = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
const namespace = 'webscope-fetch'
const other = { ns: 'other', revision: 1 }
const webscope = { ns: namespace, revision: 12, value: { searchMode: 'auto', fetchMode: 'auto' } }

function boot(initial = [other]) {
  let namespaces = initial
  let subscribe
  let renderSlot
  let plugin
  const calls = []
  const accepted = []
  const mutations = []
  const disposers = []
  function update(rows) {
    namespaces = rows
    subscribe?.()
  }
  const mirror = {
    getSnapshot: () => ({ view: { namespaces } }),
    acceptView(row) {
      accepted.push(row)
      update([...namespaces, row])
    },
  }
  const config = {
    getSnapshot() {
      const row = namespaces.find(candidate => candidate.ns === namespace)
      return row ? { status: 'ready', revision: row.revision } : { status: 'unavailable' }
    },
    subscribe(listener) {
      subscribe = listener
      return () => { subscribe = undefined }
    },
    async mutate(ops, revision) {
      mutations.push({ ops, revision })
      return true
    },
  }
  // Apply the dynamic Client plugin with Service doubles, without rendering a page.
  runInNewContext(client, { window: { __DSH_BOOT__: { release: { version: '0.4.0-rc.1' } }, __ModuleLoader__: {
    load({ factory }) {
      plugin = factory(() => ({ createElement: (_component, props) => props }))
    },
  } } })
  assert.ok(plugin.inject.includes('remote:credentials'))
  assert.ok(plugin.inject.includes('remote:settings'))
  plugin.apply({
    effect: start => disposers.push(start()),
    locale: { register() {} },
    configForms: {
      get(ns) { assert.equal(ns, namespace); return config },
      describe: () => mirror,
    },
    remote: { settings: {
      describe: () => new Promise(resolve => calls.push(resolve)),
    } },
    slots: {
      inject: (_slot, register) => register(),
      register: (_entry, render) => { renderSlot = render },
    },
  })
  return {
    form: renderSlot({ view: 'page' }).form,
    calls, accepted, mutations, mirror, update,
    dispose: () => disposers.forEach(dispose => dispose?.()),
  }
}

function described(...namespaces) {
  return { ok: true, value: { namespaces } }
}

test('recovers a missing Webscope row and keeps the shared revisioned form', async () => {
  const { form, calls, accepted, mutations, mirror } = boot()
  assert.equal(form.getSnapshot().status, 'unavailable')
  await setImmediate()
  assert.equal(calls.length, 1)
  const first = form.retry()
  assert.equal(form.retry(), first)
  calls[0]({ ok: false })
  await first
  assert.equal(form.getSnapshot().status, 'unavailable')
  assert.equal(calls.length, 1)

  const retry = form.retry()
  await setImmediate()
  assert.equal(calls.length, 2)
  calls[1](described({ ...other, revision: 9 }, webscope))
  await retry
  assert.deepEqual(accepted, [webscope])
  assert.deepEqual(mirror.getSnapshot().view.namespaces, [other, webscope])
  assert.equal(form.getSnapshot().status, 'ready')
  const ops = [{ op: 'set', path: ['fetchMode'], value: 'local' }]
  assert.equal(await form.mutate(ops, form.getSnapshot().revision), true)
  assert.deepEqual(mutations, [{ ops, revision: 12 }])
})

test('starts recovery on a transition to missing and preserves a newer mirror answer', async () => {
  const { form, calls, accepted, update } = boot([webscope])
  await setImmediate()
  assert.equal(calls.length, 0)
  update([other])
  await setImmediate()
  assert.equal(calls.length, 1)
  const retry = form.retry()
  update([other, { ...webscope, revision: 13 }])
  calls[0](described(webscope))
  await retry
  assert.deepEqual(accepted, [])
  assert.equal(form.getSnapshot().revision, 13)
})

test('discards a recovery response after the plugin is disposed', async () => {
  const { form, calls, accepted, dispose } = boot()
  const retry = form.retry()
  await setImmediate()
  dispose()
  calls[0](described(webscope))
  await retry
  assert.deepEqual(accepted, [])
  assert.equal(form.retry(), undefined)
})
