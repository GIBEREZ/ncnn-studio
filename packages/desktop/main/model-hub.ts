import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { lstat, mkdir, open, readdir, statfs, unlink, link, realpath } from 'node:fs/promises'
import { basename, join, relative, isAbsolute, sep } from 'node:path'
import {
  sets,
  transferRequest,
  type TransferRequest,
  type ModelSummary
} from '../../protocol/model-hub'
import { workshopNumber } from '../../protocol'
import type { Store } from './store'
import { pathFor } from './content'
import { modId } from './projects'
import { weightOrigins, officialGet } from './official'
import { bindWeights } from './h3'
import catalog from './h3-weights.json'

type FileSpec = { path: string; bytes: number; sha256?: string }
type Job = NonNullable<ModelSummary['job']>
function required(key: TransferRequest['set']) {
  return catalog.filter(({ path: p }) => {
    if (key === 'full') return true
    if (p.includes('pi-h3')) return false
    if (key === 'reference') return true
    if (
      p.includes('/ref2va/') ||
      p.includes('encoder_temporal') ||
      p.startsWith('audio_vae/encoder') ||
      /-(audio|both)\.bin$/.test(p)
    )
      return false
    return (
      key === 'image' ||
      (!p.startsWith('vision/') && !p.includes('encoder_spatial') && !p.endsWith('-video.bin'))
    )
  })
}
async function folder(root: string) {
  await mkdir(root, { recursive: true })
  if (!(await lstat(root)).isDirectory()) throw Error('模型目录不支持链接')
}
async function destPath(root: string, path: string) {
  const parts = path.split('/')
  const leaf = parts.pop()!
  for (const part of parts) {
    root = join(root, part)
    await folder(root)
  }
  return join(root, leaf)
}
async function regular(path: string) {
  try {
    const info = await lstat(path)
    if (!info.isFile() || info.nlink !== 1) throw Error('仅支持普通文件 ' + basename(path))
    return info.size
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw e
  }
}
async function walk(root: string, modelsOnly = false) {
  const files: FileSpec[] = []
  async function visit(dir: string, depth: number) {
    if (depth > 14) throw Error('目录嵌套过深')
    for (const node of await readdir(dir, { withFileTypes: true })) {
      if (node.name.startsWith('.') || node.name.endsWith('.studio-part')) continue
      const full = join(dir, node.name)
      if (node.isSymbolicLink()) throw Error('模型文件夹不支持链接')
      if (node.isDirectory()) await visit(full, depth + 1)
      else if (node.isFile()) {
        if (
          modelsOnly &&
          !/\.(param|bin|safetensors|onnx|gguf|json|txt|f32|model|vocab|tiktoken|npy|npz|pt|pth|ckpt|data|weights|xml|yaml|yml|bpe)$|^(license|notice)$/i.test(
            node.name
          )
        )
          continue
        files.push({ path: relative(root, full).split(sep).join('/'), bytes: (await lstat(full)).size })
        if (files.length > 10000) throw Error('模型目录文件过多')
      }
    }
  }
  await visit(root, 0)
  return files
}
async function free(dir: string) {
  const s = await statfs(dir)
  return s.bavail * s.bsize
}
const sum = (xs: FileSpec[]) => xs.reduce((s, x) => s + x.bytes, 0)
const inside = (base: string, child: string) => {
  const rel = relative(base, child)
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)
}

export class ModelHub {
  private controller?: AbortController
  private work?: Promise<void>
  private jobs = new Map<string, Job>()
  constructor(private db: Store) {}
  get busy() {
    return !!this.controller
  }
  async directory(raw: unknown) {
    const id = workshopNumber.parse(raw)
    if (id !== modId && !this.db.list('apps').some((a) => a.workshopId === id)) throw Error('未安装的 Mod')
    const root = pathFor(this.db.modelDir, id, 'model')
    if (id === modId && !existsSync(join(root, 'processor', 'vocab.txt'))) {
      const selected = this.db.get('h3Prefs', 'current')?.models
      const paired = selected && this.db.get('h3Assets', selected)
      if (
        paired &&
        paired.kind === 'models' &&
        basename(paired.path) === basename(root) &&
        existsSync(join(paired.path, 'processor', 'vocab.txt')) &&
        (await lstat(paired.path)).isDirectory() &&
        (!existsSync(root) || (await readdir(root)).length === 0)
      )
        return paired.path
    }
    await folder(root)
    return root
  }
  async state(raw: unknown): Promise<ModelSummary> {
    const id = workshopNumber.parse(raw),
      directory = await this.directory(id)
    const files = await walk(directory),
      map = new Map(files.map((f) => [f.path, f.bytes]))
    return {
      id,
      directory,
      files: files.length,
      bytes: sum(files),
      free: await free(directory),
      official: id === modId,
      job: this.jobs.get(id),
      sets:
        id !== modId
          ? []
          : sets.map((key) => {
              const items = required(key),
                missing = items.filter((f) => map.get(f.path) !== f.bytes)
              return {
                key,
                count: items.length,
                present: items.length - missing.length,
                bytes: sum(items),
                missing: sum(missing),
                conflict: missing.find((f) => map.has(f.path))?.path
              }
            })
    }
  }
  pause() {
    this.controller?.abort()
  }
  close() {
    this.pause()
    return this.work
  }
  async start(raw: unknown, choose: () => Promise<string | undefined>) {
    if (this.busy) throw Error('已有模型正在传输')
    const request = transferRequest.parse(raw)
    const { id, source } = request
    const root = await this.directory(id)
    if (source !== 'local' && id !== modId) throw Error('此项目未登记下载源')
    let local: string | undefined
    if (source === 'local') {
      local = await choose()
      if (!local) return false
      if (id === modId && existsSync(join(local, 'h3', 'processor'))) local = join(local, 'h3')
      local = await realpath(local)
      const target = await realpath(root)
      if (target === local) {
        if (id === modId) bindWeights(this.db, root)
        return true
      }
      if (inside(local, target) || inside(target, local)) throw Error('请从独立目录导入')
    }
    const job: Job = { file: '', done: 0, total: 0, busy: true, phase: '正在整理文件' }
    this.jobs.set(id, job)
    const controller = (this.controller = new AbortController())
    this.work = this.transfer(request, root, local, job, controller.signal)
      .then(() => {
        job.phase = '已完成'
      })
      .catch((error) => {
        job.phase = controller.signal.aborted ? '已暂停' : '传输中断'
        if (!controller.signal.aborted) job.error = error instanceof Error ? error.message : '请重试'
      })
      .finally(() => {
        job.busy = false
        this.controller = undefined
        this.work = undefined
      })
    return true
  }
  private async transfer(
    req: TransferRequest,
    root: string,
    local: string | undefined,
    job: Job,
    signal: AbortSignal
  ) {
    const { id, source, set } = req
    let wanted: FileSpec[]
    if (local) {
      const files = await walk(local, true)
      if (id === modId) {
        const paths = new Map(files.map((f) => [f.path, f.bytes]))
        wanted = catalog.filter((f) => paths.has(f.path))
        const wrong = wanted.find((f) => paths.get(f.path) !== f.bytes)
        if (wrong) throw Error('本地文件大小与 H3 清单不符 · ' + wrong.path)
      } else wanted = files
      if (!wanted.length) throw Error('请选择包含模型文件的目录')
    } else wanted = required(set)
    const queue: { spec: FileSpec; dest: string }[] = []
    let needed = 0
    for (const spec of wanted) {
      signal.throwIfAborted()
      const dest = await destPath(root, spec.path)
      const size = await regular(dest)
      if (size === spec.bytes) continue
      if (size !== undefined) throw Error('已有同名文件大小不同，已保留原文件 · ' + spec.path)
      const partial = (await regular(dest + '.studio-part')) ?? 0
      if (partial > spec.bytes) throw Error('临时文件过大 · ' + spec.path)
      job.total += spec.bytes
      needed += spec.bytes - (!spec.sha256 ? 0 : partial)
      queue.push({ spec, dest })
    }
    if (needed > (await free(root)))
      throw Error('磁盘空间不足，仍需 ' + (needed / 1073741824).toFixed(2) + ' GiB')
    for (const { spec, dest } of queue) {
      signal.throwIfAborted()
      job.file = spec.path
      const origin = source === 'local' ? undefined : weightOrigins[source] + spec.path
      await this.file(spec, dest, local ? join(local, spec.path) : undefined, origin, job, signal)
    }
    if (id === modId) {
      const state = await this.state(id)
      if (state.sets[0].missing === 0) bindWeights(this.db, root)
    }
  }
  private async file(
    spec: FileSpec,
    dest: string,
    src: string | undefined,
    url: string | undefined,
    job: Job,
    signal: AbortSignal
  ) {
    const part = dest + '.studio-part'
    let offset = (await regular(part)) ?? 0
    const hash = createHash('sha256')
    if (offset && !spec.sha256) {
      await unlink(part)
      offset = 0
    }
    if (offset) {
      job.phase = '核对断点'
      for await (const chunk of createReadStream(part, { signal })) {
        hash.update(chunk)
        job.done += chunk.length
      }
    }
    const append = await open(part, offset ? 'a' : 'w')
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
    const timeout = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const reset = () => {
      clearTimeout(timer)
      timer = setTimeout(() => timeout.abort(), 90000)
    }
    async function write(chunk: Uint8Array) {
      if (offset + chunk.length > spec.bytes) throw Error('文件超出清单大小')
      await append.writeFile(chunk, { signal })
      hash.update(chunk)
      offset += chunk.length
      job.done += chunk.length
    }
    try {
      if (offset < spec.bytes && src) {
        job.phase = '正在导入'
        for await (const chunk of createReadStream(src, {
          start: offset,
          signal,
          highWaterMark: 1024 * 1024
        }))
          await write(chunk)
      } else if (offset < spec.bytes && url) {
        job.phase = '正在下载'
        reset()
        const response = await officialGet(url, AbortSignal.any([signal, timeout.signal]), offset)
        if (!response.ok || !response.body)
          throw Error('社区下载失败 · HTTP ' + response.status + '，可切换来源继续')
        reader = response.body.getReader()
        if (response.status === 206) {
          const range = response.headers.get('content-range')
          if (!range?.startsWith('bytes ' + offset + '-') || !range.endsWith('/' + spec.bytes))
            throw Error('服务器返回了错误的文件分段')
        } else if (offset) {
          throw Error('该来源不支持续传，请切换另一个来源继续')
        }
        for (;;) {
          reset()
          const { done, value } = await reader.read()
          if (done) break
          await write(value)
        }
      }
    } finally {
      clearTimeout(timer)
      timeout.abort()
      await reader?.cancel().catch(() => {})
      await append.close()
    }
    signal.throwIfAborted()
    if (offset !== spec.bytes) throw Error('文件传输不完整，可以继续下载')
    if (spec.sha256 && hash.digest('hex') !== spec.sha256) {
      await unlink(part)
      throw Error('文件校验失败，请重试 · ' + spec.path)
    }
    await link(part, dest)
    await unlink(part)
  }
}
