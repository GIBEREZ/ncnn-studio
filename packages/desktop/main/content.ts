import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  stat,
  writeFile,
  lstat,
  rename,
  realpath
} from 'node:fs/promises'
import { join, resolve, relative, isAbsolute, sep } from 'node:path'
import { workshopNumber, type Model, type Manifest } from '../../protocol'
import { pack, unpack } from './workshop'
import type { Store, Installed } from './store'
import { digest } from './runtime'

// The local namespace is deterministic across machines, but does not assert
// ownership. No Internet lookup or fabricated publisher verification.
export function localNumber(key: string) {
  const n = createHash('sha256')
    .update('ncnn-studio/1/' + key)
    .digest()
    .readBigUInt64BE()
  return (10000000000000000000n + (n % 8000000000000000000n)).toString()
}
export function appNumber(meta: Manifest) {
  return meta.workshopId || localNumber('app:' + meta.id)
}
export function pathFor(root: string, num: string, type: 'mod' | 'model') {
  return join(root, 'content', type + '_' + workshopNumber.parse(num))
}
export function modDir(root: string, a: Installed) {
  return pathFor(root, a.workshopId!, 'mod')
}
export function packagePath(root: string, a: Installed) {
  return join(modDir(root, a), a.meta.version + '.napp')
}
export function checkIdentity(db: Store, num: string, alias: string, type: 'model' | 'app') {
  if (num === localNumber('app:studio.h3') && (alias !== 'studio.h3' || type !== 'app'))
    throw Error('此 ID 为 MiniMax H3 Vulkan 官方示例保留')
  for (const a of db.list('apps')) {
    if (a.workshopId === num && (type !== 'app' || a.meta.id !== alias))
      throw Error('ID 已分配给 ' + a.meta.name)
    if (type === 'app' && a.meta.id === alias && a.workshopId && a.workshopId !== num)
      throw Error('同名 Mod 使用了不同工坊 ID，已拒绝覆盖。')
  }
  for (const m of db.list('models'))
    if (m.workshopId === num && (type !== 'model' || m.id !== alias)) throw Error('ID 已分配给模型 ' + m.name)
}
export async function persistPackage(root: string, a: Installed) {
  await mkdir(pathFor(root, a.workshopId!, 'model'), { recursive: true })
  const path = packagePath(root, a)
  const source = join(modDir(root, a), 'versions', a.meta.version)
  await mkdir(source, { recursive: true })
  for (const [file, contents] of [
    ['main.ts', a.code],
    ['manifest.json', JSON.stringify(a.meta, null, 2)]
  ]) {
    const dest = join(source, file)
    if (!existsSync(dest)) await writeFile(dest, contents, { flag: 'wx' })
  }
  if (!existsSync(path))
    await writeFile(path, pack({ manifest: JSON.stringify(a.meta), code: a.code }), { flag: 'wx' })
  await verifyPackage(root, a)
}
export async function verifyPackage(root: string, a: Installed) {
  const path = packagePath(root, a)
  if (!existsSync(path) || (await stat(path)).size > 400000 || unpack(await readFile(path)).hash !== a.hash)
    throw Error('Mod 文件丢失或校验不符，请重新导入：' + a.meta.name)
  const source = join(modDir(root, a), 'versions', a.meta.version)
  const verified = await readProject(source)
  if (verified.hash !== a.hash) throw Error('Mod 源码被修改，请提升版本号后重新导入：' + a.meta.name)
  a.code = verified.code
}

export async function readProject(dir: string) {
  async function read(name: string, limit: number) {
    const file = join(dir, name)
    const info = await lstat(file)
    if (!info.isFile() || info.size > limit) throw Error('项目文件无效 ' + name)
    return readFile(file, 'utf8')
  }
  return unpack(pack({ manifest: await read('manifest.json', 16384), code: await read('main.ts', 262144) }))
}

export async function copyTree(from: string, to: string) {
  if (resolve(from).toLowerCase() === resolve(to).toLowerCase()) return
  if (!(await lstat(from)).isDirectory()) throw Error('无效的项目目录 ' + from)
  await mkdir(to, { recursive: true })
  if (!(await lstat(to)).isDirectory()) throw Error('不支持目录链接 ' + to)
  for (const part of await readdir(from, { withFileTypes: true })) {
    const a = join(from, part.name),
      b = join(to, part.name)
    if (part.isDirectory()) await copyTree(a, b)
    else if (part.isFile()) {
      if (!existsSync(b)) await copyFile(a, b, 1)
      if (!(await lstat(b)).isFile()) throw Error('项目文件无效 ' + part.name)
      if ((await digest([a])) !== (await digest([b]))) {
        if (
          part.name.endsWith('.napp') &&
          (await stat(a)).size <= 400000 &&
          (await stat(b)).size <= 400000 &&
          unpack(await readFile(a)).hash === unpack(await readFile(b)).hash
        )
          continue
        throw Error('项目文件冲突，已保留原文件 ' + part.name)
      }
    } else throw Error('项目中不允许链接 ' + part.name)
  }
}
async function prefixLegacy(root: string, num: string, kind: 'mod' | 'model') {
  const parent = await realpath(join(root, 'content'))
  const from = join(parent, workshopNumber.parse(num)),
    to = join(parent, kind + '_' + num)
  if (!existsSync(from)) return
  if (!(await lstat(from)).isDirectory() || (await realpath(from)) !== from) throw Error('旧工坊目录无效')
  if (!existsSync(to)) await rename(from, to)
  else await copyTree(from, to)
}
async function copyModel(m: Model, old: string, root: string) {
  const dir = pathFor(root, m.workshopId!, 'model')
  await mkdir(dir, { recursive: true })
  const base = join(dir, 'model')
  if (old !== base) {
    for (const ext of ['.param', '.bin']) {
      if (!existsSync(base + ext)) await copyFile(old + ext, base + ext, 1)
    }
    if ((await digest([base + '.param', base + '.bin'])) !== m.hash) throw Error('迁移校验失败：' + m.name)
  }
  return { ...m, directory: dir }
}
export async function initializeContent(db: Store) {
  await mkdir(join(db.modelDir, 'content'), { recursive: true })
  if (db.get('folders', 'schema') === '4') return
  const models: Model[] = []
  for (const m of db.list('models')) {
    const num = m.workshopId || localNumber('model:' + m.hash)
    if (m.workshopId) await prefixLegacy(db.modelDir, num, 'model')
    const old = db.modelPath(m)
    checkIdentity(db, num, m.id, 'model')
    models.push(await copyModel({ ...m, workshopId: num }, old, db.modelDir))
  }
  const apps = db.list('apps')
  for (const a of apps) {
    a.workshopId = appNumber(a.meta)
    await prefixLegacy(db.modelDir, a.workshopId, 'mod')
    checkIdentity(db, a.workshopId, a.meta.id, 'app')
    await persistPackage(db.modelDir, a)
  }
  db.transaction(() => {
    for (const m of models) db.set('models', m.id, m)
    for (const a of apps) db.set('apps', a.hash, a)
    db.set('folders', 'schema', '4')
  })
}
export async function relocate(db: Store, target: string) {
  const previous = db.modelDir
  if (resolve(previous).toLowerCase() === resolve(target).toLowerCase()) return
  const rel = relative(previous, target)
  if (!isAbsolute(rel) && !rel.startsWith('..' + sep)) throw Error('请在当前工坊之外选择独立的目录')
  if (existsSync(target) && (await readdir(target)).length)
    throw Error('目标工坊已有文件，请选择空目录，避免覆盖')
  await mkdir(join(target, 'content'), { recursive: true })
  const models: Model[] = []
  for (const m of db.list('models')) models.push(await copyModel(m, db.modelPath(m), target))
  const copied = new Set<string>()
  for (const a of db.list('apps')) {
    await verifyPackage(previous, a)
    if (!copied.has(a.workshopId!)) {
      await copyTree(modDir(previous, a), modDir(target, a))
      const assets = pathFor(previous, a.workshopId!, 'model')
      if (existsSync(assets)) await copyTree(assets, pathFor(target, a.workshopId!, 'model'))
      copied.add(a.workshopId!)
    }
    await verifyPackage(target, a)
  }
  // Keep paired weight folders even when a Mod was uninstalled or has not yet been pulled.
  const moved = new Set([...copied, ...models.map((m) => m.workshopId!)])
  for (const part of await readdir(join(previous, 'content'), { withFileTypes: true })) {
    const num = /^model_([1-9]\d*)$/.exec(part.name)?.[1]
    if (!num || !part.isDirectory() || moved.has(num)) continue
    await copyTree(join(previous, 'content', part.name), pathFor(target, num, 'model'))
    moved.add(num)
  }
  const assets = db
    .list('h3Assets')
    .filter(
      (a) => a.kind === 'models' && /^model_[1-9]\d*$/.test(relative(join(previous, 'content'), a.path))
    )
  for (const asset of assets) {
    const dest = join(target, relative(previous, asset.path))
    if (!moved.has(dest.slice(dest.lastIndexOf('_') + 1))) continue
    asset.path = dest
  }
  // Copy the offline inbox, including optional companion model directories.
  for (const file of await readdir(previous, { withFileTypes: true })) {
    if (!file.isFile() || !file.name.endsWith('.napp')) continue
    const src = join(previous, file.name),
      out = join(target, file.name)
    await copyFile(src, out, 1)
    if ((await digest([src])) !== (await digest([out]))) throw Error('工坊包复制失败')
    if (existsSync(src + '.models')) {
      await mkdir(out + '.models')
      for (const part of await readdir(src + '.models', { withFileTypes: true })) {
        if (!part.isFile()) throw Error('不支持嵌套模型目录或链接')
        const from = join(src + '.models', part.name),
          to = join(out + '.models', part.name)
        await copyFile(from, to, 1)
        if ((await digest([from])) !== (await digest([to]))) throw Error('模型包复制失败')
      }
    }
  }
  db.transaction(() => {
    for (const m of models) db.set('models', m.id, m)
    for (const asset of assets) db.set('h3Assets', asset.id, asset)
    db.set('folders', 'workshop', target)
  })
}
