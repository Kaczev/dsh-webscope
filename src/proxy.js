import { execFile } from 'node:child_process'
import { isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const INTERNET_SETTINGS = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'

function loopbackProxy(value, allowBare = false) {
  if (typeof value !== 'string') return ''
  const input = value.trim()
  const url = allowBare && !input.includes('://') ? `http://${input}` : input
  const match = /^http:\/\/(127\.0\.0\.1|\[::1\]):([0-9]{1,5})\/?$/i.exec(url)
  const port = Number(match?.[2])
  return port >= 1 && port <= 65535 ? `http://${match[1]}:${port}` : ''
}

function windowsProxy(output) {
  const enabled = /^\s*ProxyEnable[ \t]+REG_DWORD[ \t]+0x0*1[ \t]*$/im.test(output)
  if (!enabled) return ''
  const value = /^[ \t]*ProxyServer[ \t]+REG_SZ[ \t]+([^\r\n]+)/im.exec(output)?.[1].trim()
  if (!value) return ''
  if (!value.includes('=')) return loopbackProxy(value, true)
  const endpoints = new Map(value.split(';').map(entry => {
    const sep = entry.indexOf('=')
    return sep < 0 ? ['', ''] : [entry.slice(0, sep).trim().toLowerCase(), entry.slice(sep + 1).trim()]
  }))
  return loopbackProxy(endpoints.get('https'), true) || loopbackProxy(endpoints.get('http'), true)
}

async function readWindowsSettings(signal, env) {
  const root = env.SystemRoot ?? env.SYSTEMROOT
  if (!root || !isAbsolute(root)) throw new Error('Could not locate the Windows system directory for proxy detection.')
  try {
    const { stdout } = await exec(join(root, 'System32', 'reg.exe'), ['query', INTERNET_SETTINGS], {
      signal, windowsHide: true, timeout: 2000, maxBuffer: 64 * 1024,
    })
    return stdout
  } catch (error) {
    signal?.throwIfAborted()
    throw new Error('Webscope could not read Windows proxy settings.', { cause: error })
  }
}

// Webscope chooses one guarded route per tool call, including redirects and browser requests.
export async function detectProxy({ env = process.env, platform = process.platform, readSettings = readWindowsSettings, signal } = {}) {
  signal?.throwIfAborted()
  for (const key of ['HTTPS_PROXY', 'HTTP_PROXY', 'ALL_PROXY']) {
    const proxy = loopbackProxy(env[key.toLowerCase()] ?? env[key])
    if (proxy) return proxy
  }
  if (platform !== 'win32') return ''
  const output = await readSettings(signal, env)
  signal?.throwIfAborted()
  return windowsProxy(output)
}
