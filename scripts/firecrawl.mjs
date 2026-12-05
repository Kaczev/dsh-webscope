import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { EXECUTABLE } from '../src/firecrawl.js'

const provenance = Object.freeze({
  name: 'firecrawl-local',
  version: '0.1.1',
  repository: 'https://github.com/firecrawl/firecrawl',
  commit: 'cb8e1c09106eaa600dafad67806fbde5e0a708a8',
  crate: 'apps/local',
  target: 'x86_64-pc-windows-msvc',
  rustc: '1.100.0',
  cargoArgs: ['build', '--release', '--locked', '--bin', 'firecrawl-local'],
  buildEnv: { CARGO_PROFILE_RELEASE_LTO: 'false', CARGO_PROFILE_RELEASE_CODEGEN_UNITS: '16' },
  patches: [
    { path: 'scripts/firecrawl-proxy.patch', sha256: 'c5c64eb9ae76cf48d77ae237f9c6d8b314314d8246e20d4e4d2084c18cacb770' },
    { path: 'scripts/firecrawl-rendering.patch', sha256: 'c6b64a7e060169d6bde03cbeca6909a5e9b06642471c884b49096cf23b1b6a0b' },
  ],
  sha256: '2986b9625d08c55791b39a934f2bd493cf5b3b7ba416b5237b84cf2ee6149a49',
})
const metadataPath = fileURLToPath(new URL('../vendor/firecrawl-local-win32-x64.json', import.meta.url))
const metadata = `${JSON.stringify(provenance, null, 2)}\n`

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

async function verifyBinary(path) {
  const hash = sha256(await readFile(path))
  if (hash !== provenance.sha256) throw new Error(`Firecrawl Local SHA-256 mismatch for ${path}: ${hash}`)
}

async function verifyPatches() {
  for (const { path, sha256: expected } of provenance.patches) {
    const patch = await readFile(new URL(`../${path}`, import.meta.url), 'utf8')
    if (sha256(patch.replaceAll('\r\n', '\n')) !== expected) {
      throw new Error(`Firecrawl Local source patch SHA-256 mismatch for ${path}.`)
    }
  }
}

async function main([command, source, ...extra]) {
  if (command === 'stage' && source && extra.length === 0) {
    await verifyPatches()
    await verifyBinary(source)
    await mkdir(dirname(EXECUTABLE), { recursive: true })
    await copyFile(source, EXECUTABLE)
    await verifyBinary(EXECUTABLE)
    await writeFile(metadataPath, metadata, 'utf8')
    console.log(`Staged Firecrawl Local ${provenance.version} (${provenance.target}).`)
    return
  }
  if (command === 'verify' && source === undefined) {
    await verifyPatches()
    await verifyBinary(EXECUTABLE)
    if (await readFile(metadataPath, 'utf8') !== metadata) throw new Error('Firecrawl Local provenance mismatch.')
    console.log(`Verified Firecrawl Local SHA-256: ${provenance.sha256}`)
    return
  }
  throw new Error('Use npm run stage:firecrawl -- <firecrawl-local.exe>, or npm pack to verify and package.')
}

try {
  await main(process.argv.slice(2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
