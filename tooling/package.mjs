import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, readFileSync } from 'node:fs'

// electron-builder cleans win-unpacked before each build. After first launch
// that directory is a live installation, so build outside it from then on.
const target = process.argv[2]
if (!['nsis', 'dir'].includes(target)) throw Error('Unknown target')
await import('./icon.mjs')
const version = JSON.parse(readFileSync('package.json', 'utf8')).version
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Invalid release version')
const base = 'release/' + version
const out = existsSync(base) ? base + '-' + Date.now() : base
console.log('保留已有安装目录，新版本输出目录为 ' + out)
const args = [
  '--win',
  target,
  '--x64',
  '--config',
  'tooling/electron-builder.yml',
  '--config.directories.output=' + out
]
const cli = createRequire(import.meta.url).resolve('electron-builder/cli.js')
const result = spawnSync(process.execPath, [cli, ...args], { stdio: 'inherit' })
if (result.error) throw result.error
process.exitCode = result.status ?? 1
