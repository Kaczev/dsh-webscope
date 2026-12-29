import { execFileSync } from 'node:child_process'
import test from 'node:test'

// The callback runs without closures in DSH's Node/Electron, not the test runner.
export function hostTest(name, fn) {
  const { DSH_INSTALL_DIR, DSH_NODE_EXECUTABLE } = process.env
  test(name, { skip: !DSH_INSTALL_DIR || !DSH_NODE_EXECUTABLE ? 'Run inside a DSH shell' : false }, () => {
    const input = `
      const anchor = require('node:path').join(process.env.DSH_INSTALL_DIR, 'package.json')
      const hostRequire = require('node:module').createRequire(anchor)
      require('node:assert/strict').equal(hostRequire(anchor).name, '@deepseek-ai/dsh')
      globalThis.fetch = async () => { throw new Error('Unexpected network request') }
      ;(${fn.toString()})(hostRequire).then(() => console.log('Host test passed.'), error => {
        console.error(error)
        process.exitCode = 1
      })
    `
    const output = execFileSync(DSH_NODE_EXECUTABLE, ['--input-type=commonjs', '-'], {
      cwd: new URL('../', import.meta.url), input, encoding: 'utf8', timeout: 30_000, windowsHide: true,
      env: { ELECTRON_RUN_AS_NODE: '1', DSH_INSTALL_DIR, SystemRoot: process.env.SystemRoot },
    })
    if (!output.includes('Host test passed.')) throw new Error('Host test did not finish')
  })
}
