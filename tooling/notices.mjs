import { readFileSync, readdirSync, realpathSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { homedir } from 'node:os'

const text = (p) => readFileSync(p, 'utf8')
const seen = new Set()
const parts = [
  'NCNN Studio ' + JSON.parse(text('package.json')).version + ' · Third party notices',
  'See also NCNN-LICENSE.txt and Electron’s Chromium notices.'
]
function include(label, dir) {
  const names = readdirSync(dir).filter((f) => /^(licen[sc]e|notice|copyright)([.-].*)?$/i.test(f))
  parts.push(label, ...names.map((name) => text(join(dir, name))))
}
function walk(name, base) {
  const dir = join(base, 'node_modules', name)
  if (!existsSync(join(dir, 'package.json'))) return
  const location = realpathSync(dir)
  if (seen.has(location)) return
  seen.add(location)
  const pkg = JSON.parse(text(join(location, 'package.json')))
  include(name + ' ' + pkg.version + ' · ' + pkg.license, location)
  for (const dep of Object.keys(pkg.dependencies || {}))
    walk(
      dep,
      dirname(location).endsWith('node_modules')
        ? dirname(dirname(location))
        : dirname(dirname(dirname(location)))
    )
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
const registry = join(
  process.env.CARGO_HOME ||
    (existsSync('.local/cargo') ? resolve('.local/cargo') : join(homedir(), '.cargo')),
  'registry/src'
)
for (const [, name, version] of text('packages/native/runtime/Cargo.lock').matchAll(
  /\[\[package\]\]\s+name = "([^"]+)"\s+version = "([^"]+)"\s+source = "registry/g
)) {
  const label = name + '-' + version
  for (const reg of readdirSync(registry)) {
    const dir = join(registry, reg, label)
    if (existsSync(dir)) {
      include(label, dir)
      break
    }
  }
}
mkdirSync('.local/bundle', { recursive: true })
writeFileSync('.local/bundle/THIRD-PARTY-NOTICES.txt', parts.join('\n\n'))
