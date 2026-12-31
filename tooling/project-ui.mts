// Build the separate, first-party project. The Studio installer never runs this script.
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pack, unpack } from '../packages/desktop/main/workshop'
import { h3VideoPeer } from '../packages/protocol/h3'
const dir = resolve(process.argv[2])
const src = resolve('packages/mods/mod_17757120441093120676')
const sha = (path: string) =>
  createHash('sha256')
    .update(readFileSync(join(dir, path)))
    .digest('hex')
for (const name of ['manifest.json', 'main.ts', 'workspace.tsx', 'workspace.css'])
  copyFileSync(join(src, name), join(dir, name))
const body = pack({
  manifest: readFileSync(join(src, 'manifest.json'), 'utf8'),
  code: readFileSync(join(src, 'main.ts'), 'utf8')
})
const pkg = unpack(body)
writeFileSync(join(dir, pkg.meta.version + '.napp'), body)
// Reuse Studio's React instance and the SDK bridge. No access to Node in the view.
const bundle = await build({
  entryPoints: [join(src, 'workspace.tsx')],
  outfile: 'workspace.js',
  bundle: true,
  write: false,
  platform: 'browser',
  target: 'es2022',
  jsx: 'automatic',
  format: 'iife',
  globalName: 'views',
  minify: true,
  plugins: [
    {
      name: 'studio-sdk',
      setup(b) {
        b.onResolve(
          { filter: /^(react|react\/jsx-runtime|\.\.\/\.\.\/desktop\/renderer\/video-kit)$/ },
          (a) => ({ path: a.path.startsWith('.') ? h3VideoPeer : a.path, namespace: 'studio' })
        )
        b.onLoad({ filter: /.*/, namespace: 'studio' }, (a) => ({
          contents: 'module.exports = peers[' + JSON.stringify(a.path) + ']'
        }))
      }
    }
  ]
})
const script = bundle.outputFiles.find((f) => f.path.endsWith('.js'))!.text
const css = bundle.outputFiles.find((f) => f.path.endsWith('.css'))!.text
writeFileSync(
  join(dir, 'workspace.mjs'),
  'export default function create(peers){\n' +
    script +
    '\nreturn {...views,css:' +
    JSON.stringify(css) +
    '}\n}\n'
)
const index = {
  format: 1,
  mod: '17757120441093120676',
  model: '17757120441093120676',
  revision: process.argv[3],
  package: pkg.hash,
  view: sha('workspace.mjs'),
  runner: sha('bin/h3-ncnn-vulkan.exe')
}
writeFileSync(join(dir, 'project.json'), JSON.stringify(index, null, 2) + '\n')
console.log(index)
