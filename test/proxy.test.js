import assert from 'node:assert/strict'
import test from 'node:test'
import { detectProxy } from '../src/proxy.js'

const settings = (enabled, server) => `\r\nHKEY_CURRENT_USER\\Internet Settings\r\n    ProxyEnable    REG_DWORD    ${enabled}\r\n    ProxyServer    REG_SZ    ${server}\r\n`

test('prefers a supported environment proxy without a registry read or connectivity probe', async () => {
  assert.equal(await detectProxy({ platform: 'win32',
    env: { https_proxy: 'HTTP://[::1]:0080/', HTTP_PROXY: 'http://127.0.0.1:7897' },
    readSettings: () => assert.fail('registry should not be read'),
  }), 'http://[::1]:80')
})

test('uses enabled static Windows proxies and re-reads them on subsequent calls', async () => {
  let value = settings('0x1', 'http=127.0.0.1:8080;HTTPS=[::1]:7890;socks=127.0.0.1:1080')
  const options = { platform: 'win32', env: { HTTPS_PROXY: 'socks5://127.0.0.1:1080' }, readSettings: () => value }
  assert.equal(await detectProxy(options), 'http://[::1]:7890')
  value = settings('0x1', '127.0.0.1:7897')
  assert.equal(await detectProxy(options), 'http://127.0.0.1:7897')
  value = settings('0x0', '127.0.0.1:7897')
  assert.equal(await detectProxy(options), '')
})

test('ignores unsupported endpoints and PAC-only settings', async () => {
  for (const url of ['http://127.0.0.1:0', 'https://127.0.0.1:7890', 'http://localhost:7890',
    'http://10.0.0.1:7890', 'http://127.0.0.1:65536', 'http://127.0.0.1:7890/?x', 'http://user@127.0.0.1:7890']) {
    assert.equal(await detectProxy({ platform: 'win32', env: { HTTPS_PROXY: url },
      readSettings: () => settings('0x1', `https=${url}`),
    }), '')
  }
  assert.equal(await detectProxy({ env: {}, platform: 'win32',
    readSettings: () => '    AutoConfigURL    REG_SZ    https://example.com/proxy.pac\r\n',
  }), '')
})

test('propagates cancellation and does not treat a failed settings read as direct', async () => {
  const failure = new Error('registry read failed')
  await assert.rejects(detectProxy({ env: {}, platform: 'win32', readSettings: () => { throw failure } }), failure)
  const controller = new AbortController()
  await assert.rejects(detectProxy({ env: {}, platform: 'win32', signal: controller.signal,
    readSettings: () => { controller.abort(failure); return settings('0x1', '127.0.0.1:7897') },
  }), failure)
})
