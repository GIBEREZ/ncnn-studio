import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const read = (path) => readFileSync(path, 'utf8')
const clean = (s) =>
  s
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .trimEnd()
const section = '\nE. Component notices / 依赖声明\n'

function collectNotices() {
  const parts = []
  const seen = new Set()
  function include(label, dir) {
    const files = readdirSync(dir)
      .filter((f) =>
        /^(?:licen[sc]e|notice|copyright|copying|unlicense|thirdpartynoticetext)([.-].*)?$/i.test(f)
      )
      .sort()
    if (!files.length) throw Error('Missing license for ' + label)
    parts.push(label, ...files.map((f) => clean(read(join(dir, f)))))
  }
  function walk(name, base) {
    const paths = createRequire(join(base, 'package.json')).resolve.paths(name)
    const path = paths.map((p) => join(p, name)).find((p) => existsSync(join(p, 'package.json')))
    if (!path) throw Error('Missing dependency ' + name)
    const dir = realpathSync(path)
    const pkg = JSON.parse(read(join(dir, 'package.json')))
    const label = name + ' ' + pkg.version + ' · ' + pkg.license
    if (seen.has(label)) return
    seen.add(label)
    include(label, dir)
    for (const dep of Object.keys(pkg.dependencies || {}).sort()) walk(dep, dir)
  }
  for (const name of [
    'react',
    'react-dom',
    'zustand',
    'lucide-react',
    '@radix-ui/react-dialog',
    'fflate',
    'typescript',
    '@jitl/quickjs-singlefile-cjs-release-sync',
    'quickjs-emscripten-core',
    'zod',
    'tailwindcss'
  ])
    walk(name, process.cwd())
  include('steamworks.js · type declarations only', 'node_modules/steamworks.js')
  parts.push(
    'Electron ' + read('node_modules/electron/dist/version').trim(),
    clean(read('node_modules/electron/dist/LICENSE'))
  )

  // Use the actual Windows dependency tree. Cargo.lock also lists other platforms.
  const env = { ...process.env }
  if (existsSync('.local/cargo/bin/cargo.exe')) {
    env.CARGO_HOME = resolve('.local/cargo')
    env.RUSTUP_HOME = resolve('.local/rustup')
    env.Path = join(env.CARGO_HOME, 'bin') + ';' + env.Path
  }
  const registry = join(env.CARGO_HOME || join(homedir(), '.cargo'), 'registry/src')
  const tree = execFileSync(
    'cargo',
    [
      'tree',
      '--offline',
      '--locked',
      '--manifest-path',
      'packages/native/runtime/Cargo.toml',
      '--edges',
      'normal',
      '--prefix',
      'none',
      '--format',
      '{p}'
    ],
    { env, encoding: 'utf8' }
  )
  const crates = new Set()
  for (const line of tree.trim().split(/\r?\n/).slice(1)) {
    const match = /^([\w-]+) v([^\s]+)(?: \(\*\))?$/.exec(line)
    if (!match) throw Error('Unrecognized Cargo dependency')
    crates.add(match[1] + '-' + match[2])
  }
  for (const name of [...crates].sort()) {
    const dir = readdirSync(registry)
      .map((reg) => join(registry, reg, name))
      .find(existsSync)
    if (!dir) throw Error('Missing crate ' + name)
    include(name, dir)
  }
  return parts.join('\n\n') + '\n'
}

function prefix(text) {
  const i = text.indexOf(section)
  if (i < 0) throw Error('Missing component notices section in LICENSE')
  return text.slice(0, i) + section + '\n'
}

// Only an explicit update rewrites the generated appendix in the source tree.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const update = process.argv.includes('--update')
  let license = prefix(read('LICENSE')) + collectNotices()
  if (!update) {
    const dir = process.env.NCNN_SOURCE_DIR || '../ncnn-cuda'
    const ncnn = clean(read(join(dir, 'LICENSE.txt')))
    if (!license.includes(ncnn)) license += '\nAdditional ncnn build notices\n\n' + ncnn + '\n'
  }
  writeFileSync(update ? 'LICENSE' : '.local/bundle/LICENSE', license)
}

function chromiumCredits(html) {
  const entities = { amp: '&', gt: '>', lt: '<', quot: '"', '#x27': "'" }
  const decode = (text) => text.replace(/&(amp|gt|lt|quot|#x27);/g, (_, k) => entities[k])
  const blocks = html.split('<div class="product">').slice(1)
  if (!blocks.length || blocks.length !== html.match(/<pre>/g)?.length)
    throw Error('Unexpected Chromium credits structure')
  return blocks
    .map((block) => {
      const title = block.match(/<span class="title">([^<]+)<\/span>/)?.[1]
      const url = block.match(/<span class="homepage"><a href="([^"]*)"/)?.[1]
      const body = block.match(/<pre>([^<]+)<\/pre>/)?.[1]
      if (!title || url === undefined || !body) throw Error('Incomplete Chromium notice')
      return decode(title + '\n' + url + '\n\n' + body)
    })
    .join('\n\n')
}

// electron-builder has already placed both upstream notices in the staging folder.
// Only remove those staging copies once the combined file is written and verified.
export function afterPack({ appOutDir }) {
  const electron = join(appOutDir, 'LICENSE.electron.txt')
  const chromium = join(appOutDir, 'LICENSES.chromium.html')
  const target = join(appOutDir, 'LICENSE')
  const built = read('.local/bundle/LICENSE')
  const base = prefix(read('LICENSE')) + built.slice(prefix(built).length)
  if (!base.includes(clean(read(electron)))) throw Error('Electron changed. Run pnpm native again.')
  const combined =
    base + '\nF. Chromium credits\nhttps://source.chromium.org/chromium\n\n' + chromiumCredits(read(chromium))
  writeFileSync(target, combined, { flag: 'wx' })
  if (read(target) !== combined) throw Error('Incomplete packaged LICENSE')
  unlinkSync(electron)
  unlinkSync(chromium)
}
