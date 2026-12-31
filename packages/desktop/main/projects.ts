import { protocol } from 'electron'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs'
import { join, basename, dirname, relative, resolve, isAbsolute, sep } from 'node:path'
import { pathFor, readProject, appNumber, copyTree } from './content'
import type { Store } from './store'
import { h3Id } from '../../protocol/h3'

// Trust is bound to exact reviewed bytes, never to a folder name, Mod ID,
// project descriptor or a user-provided checksum.
export const oldH3Hash = '167e6750e557f4a5838e1d9ec3f18d647f508ae1620cbb1107c1a9c612dea50b'
export const h3Hash = 'ee1075085982bc9ccaa8358f439196beb8f731757eda2feb4ca1592fadde1750'
export const upstreamRunner = '5ea8f42034d81aa413a6429ef515e82c50acfa7707321d8acea431d475d95ada'
const runnerHash = 'bc8b5b76ad161264c9a5145a55803a7a41ae6f42c26f20488a15d163255d6e25'
const uiHash = 'e6c4e4e42ad1b30d9b9c18a8fd27115515c4b927b45826f2458c5a7c22da4af8'
export const modId = '17757120441093120676'
export const weightId = modId
const nativeName = 'h3-ncnn-vulkan.exe'
export const h3Folder = (db: Store) => pathFor(db.modelDir, modId, 'mod')
export const weightFolder = (db: Store) => pathFor(db.modelDir, weightId, 'model')
export const needsProject = '请在创意工坊拉取官方示例，或载入完整的 mod_' + modId + ' 文件夹'

function checked(file: string, expected: string | string[], max: number) {
  const info = lstatSync(file, { throwIfNoEntry: false })
  if (!info?.isFile() || info.size > max) throw Error(needsProject)
  const bytes = readFileSync(file)
  if (![expected].flat().includes(createHash('sha256').update(bytes).digest('hex')))
    throw Error('项目文件校验失败 · ' + basename(file))
  return bytes
}
function runner(root: string) {
  const bin = join(root, 'bin')
  if (
    !lstatSync(root, { throwIfNoEntry: false })?.isDirectory() ||
    !lstatSync(bin, { throwIfNoEntry: false })?.isDirectory() ||
    readdirSync(bin).length !== 1
  )
    throw Error(needsProject)
  const path = join(bin, nativeName)
  checked(path, [runnerHash, upstreamRunner], 32 << 20)
  return path
}
function enabled(db: Store) {
  const a = db.get('apps', h3Hash)
  return a?.current && a.enabled && a.workshopId === modId && a.meta.id === h3Id
}
export function verifiedRunner(db: Store) {
  if (!enabled(db)) throw Error(needsProject)
  return runner(h3Folder(db))
}
export function verifyProject(root: string) {
  runner(root)
  if (existsSync(join(root, 'workspace.mjs'))) checked(join(root, 'workspace.mjs'), uiHash, 2 << 20)
  if (!lstatSync(join(root, 'src', 'main.cpp'), { throwIfNoEntry: false })?.isFile())
    throw Error(needsProject)
}
export function hasView(db: Store) {
  return enabled(db) && existsSync(join(h3Folder(db), 'workspace.mjs'))
}
export function setupProjects(db: Store) {
  // A legacy installation may still have a database entry but no external project.
  const old = db.get('apps', oldH3Hash)
  if (old?.current && old.enabled) db.set('apps', oldH3Hash, { ...old, enabled: false })
  if (enabled(db) && !existsSync(join(h3Folder(db), 'bin', nativeName))) {
    db.set('apps', h3Hash, { ...db.get('apps', h3Hash)!, enabled: false })
  }
  protocol.handle('studio-project', (request) => {
    if (!enabled(db) || request.url !== 'studio-project://view/workspace.mjs' || request.method !== 'GET')
      return new Response(null, { status: 404 })
    try {
      const bytes = checked(join(h3Folder(db), 'workspace.mjs'), uiHash, 2 << 20)
      return new Response(bytes.toString('utf8'), {
        headers: {
          'Content-Type': 'text/javascript',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store'
        }
      })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
}
export async function inspectProject(root: string) {
  if (!lstatSync(root).isDirectory()) throw Error('请选择项目目录')
  const pkg = await readProject(root)
  if (basename(root) !== 'mod_' + appNumber(pkg.meta)) throw Error('目录名应为 mod_' + appNumber(pkg.meta))
  if (pkg.meta.id === h3Id) verifyProject(root)
  return pkg
}
export async function placeProject(db: Store, root: string, num: string, native: boolean) {
  const dest = pathFor(db.modelDir, num, 'mod')
  const rel = relative(root, dest)
  if (rel && !isAbsolute(rel) && !rel.startsWith('..' + sep)) throw Error('项目目录不能包含目标工坊')
  if (resolve(root) !== resolve(dest)) {
    if (native) await copyTree(root, dest)
    else if (existsSync(join(root, 'src'))) await copyTree(join(root, 'src'), join(dest, 'src'))
  }
  if (native) verifyProject(dest)
}
export function siblingWeights(project: string) {
  const folder = join(dirname(project), 'model_' + weightId)
  return existsSync(join(folder, 'processor', 'vocab.txt')) ? folder : undefined
}
