import { lstat, readFile, readdir } from 'node:fs/promises'
import { join, isAbsolute } from 'node:path'
import { z } from 'zod'
import { id, workshopNumber } from '../protocol'
import { digest } from '../protocol/digest'
import { parseGraph, unpack } from '../desktop/main/workshop'

const key = z.union([id, workshopNumber])
const hashes = z.record(key, z.string().regex(/^[0-9a-f]{64}$/))
const numbers = z.record(key, z.object({ number: workshopNumber, cloud: z.boolean() }).strict())
async function file(path: string, limit = Number.MAX_SAFE_INTEGER) {
  const info = await lstat(path)
  if (!info.isFile() || info.size > limit) throw Error('文件过大或类型无效')
  return path
}
async function names(path: string) {
  if (!isAbsolute(path) || !(await lstat(path)).isDirectory()) throw Error('需要独立的绝对目录')
  return new Set(await readdir(path))
}
async function model(folder: string, name: string) {
  const param = await file(join(folder, name + '.param'), 32 << 20)
  const bin = await file(join(folder, name + '.bin'))
  const graph = parseGraph(await readFile(param, 'utf8'))
  return { param, bin, hash: await digest([param, bin]), ...graph }
}
async function json(path: string) {
  return JSON.parse(await readFile(await file(path, 16384), 'utf8'))
}
// This function never executes downloaded code. Revalidate when copying into
// the library. Only a prepared staging directory may be passed to submit().
export async function inspectContent(folder: string, number: string) {
  const workshopId = workshopNumber.parse(number)
  const entries = await names(folder)
  if (entries.size === 2 && entries.has('model.param') && entries.has('model.bin')) {
    return { kind: 'model' as const, workshopId, ...(await model(folder, 'model')) }
  }
  const name = [...entries].find((s) => s.endsWith('.napp'))
  if (!name || !id.safeParse(name.slice(0, -5).replace(/-\d{1,6}\.\d{1,6}\.\d{1,6}$/, '')).success)
    throw Error('缺少规范的应用包或模型')
  const source = await file(join(folder, name), 400000)
  const pkg = unpack(await readFile(source))
  if (pkg.meta.workshopId && pkg.meta.workshopId !== workshopId) throw Error('声明 ID 与 Steam 不一致')
  entries.delete(name)
  if (entries.delete(name + '.models')) {
    const assets = join(folder, name + '.models')
    const files = await names(assets)
    const sums = hashes.parse(await json(join(assets, 'index.json')))
    files.delete('index.json')
    const ids = files.delete('ids.json') ? numbers.parse(await json(join(assets, 'ids.json'))) : {}
    for (const dep of pkg.meta.models) {
      if (!files.delete(dep + '.param') || !files.delete(dep + '.bin')) throw Error('缺少模型 ' + dep)
      if ((await model(assets, dep)).hash !== sums[dep]) throw Error('模型校验失败 ' + dep)
      const num = ids[dep]?.number
      if (num && (num === workshopId || (workshopNumber.safeParse(dep).success && dep !== num)))
        throw Error('模型 ID 冲突')
    }
    if (files.size || [...Object.keys(ids), ...Object.keys(sums)].some((k) => !pkg.meta.models.includes(k)))
      throw Error('包含未声明的模型文件')
  }
  if (entries.size) throw Error('作品目录包含额外文件')
  return { kind: 'mod' as const, workshopId, source, meta: pkg.meta, hash: pkg.hash }
}
