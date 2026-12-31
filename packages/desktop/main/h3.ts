import { dialog, type BrowserWindow } from 'electron'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { existsSync } from 'node:fs'
import { writeFile, lstat, stat, readdir, rm, mkdtemp, open, rename, realpath, rmdir } from 'node:fs/promises'
import { basename, dirname, join, extname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { verifiedRunner, weightFolder } from './projects'
import type { Store } from './store'
import type { Entry } from '../../protocol'
import {
  h3Defaults,
  fileTypes,
  buildH3Args,
  outputFrames,
  type Asset,
  type H3Library,
  type H3Request,
  type FileType
} from '../../protocol/h3'

const pair = (base: string) => [base + '.param', base + '.bin']
function validateModels(root: string, mode = 't2va') {
  const missing = [
    'processor/vocab.txt',
    'processor/merges.txt',
    'processor/added_tokens.txt',
    'text_encoder/embedding.bin',
    ...pair('text_encoder/text_encoder.ncnn'),
    ...pair('vae/decoder.ncnn'),
    ...pair('audio_vae/decoder.ncnn'),
    ...pair('transformer/' + (mode === 'ref2va' ? 'ref2va' : 'fl2va') + '/transformer-core.ncnn')
  ].filter((f) => !existsSync(join(root, f)))
  if (missing.length)
    throw Error(
      'H3 目录缺少 ' + missing.slice(0, 3).join('、') + '。请选择包含 processor 和 transformer 的权重根目录'
    )
}
function remember(db: Store, kind: FileType, path: string): Asset {
  const existing = db.list('h3Assets').find((a) => a.path === path && a.kind === kind)
  if (existing) return existing
  const asset = { id: randomUUID(), kind, path, name: basename(path) }
  db.set('h3Assets', asset.id, asset)
  return asset
}
function knownAdapters(db: Store, root: string) {
  // Offer known sibling files. No directory traversal, loading or activation.
  for (const steps of [2, 4]) {
    const path = join(
      dirname(root),
      'adapters',
      'pi_h3_' + steps + 'step_adapter',
      'diffusion_pytorch_model.safetensors'
    )
    if (existsSync(path)) remember(db, 'lora', path)
  }
}
// Existing sessions contain opaque asset IDs. Repoint moved weight assets in
// place so those IDs, previous parameters and video history remain usable.
export function bindWeights(db: Store, folder: string) {
  validateModels(folder, existsSync(join(folder, 'transformer/fl2va')) ? 't2va' : 'ref2va')
  const prev = db.get('h3Prefs', 'current') ?? { ...h3Defaults }
  const assets = db.list('h3Assets').filter((a) => a.kind === 'models')
  for (const old of assets) {
    if (
      old.path !== folder &&
      !existsSync(old.path) &&
      /(?:[\\/]ncnn_cuda_h3[\\/]model[\\/]h3|[\\/]model_13652927121366097447)$/i.test(old.path)
    )
      db.set('h3Assets', old.id, { ...old, path: folder, name: basename(folder) })
  }
  const selected = remember(db, 'models', folder)
  if (!prev.models || !existsSync(db.get('h3Assets', prev.models)?.path || ''))
    db.set('h3Prefs', 'current', { ...prev, models: selected.id })
  return selected
}
export function h3Library(db: Store): H3Library {
  const local = weightFolder(db)
  if (existsSync(join(local, 'processor', 'vocab.txt'))) {
    try {
      bindWeights(db, local)
    } catch {
      /* Incomplete downloads remain manageable. */
    }
  }
  const settings = db.get('h3Prefs', 'current') ?? { ...h3Defaults }
  const root = db.get('h3Assets', settings.models)
  if (root) knownAdapters(db, root.path)
  let ready = false
  try {
    verifiedRunner(db)
    ready = true
  } catch {
    /* The workspace offers a repair action. */
  }
  return { settings, assets: db.list('h3Assets'), ready }
}
const formats = {
  image: ['jpg', 'png', 'webp', 'jpeg'],
  video: ['webm', 'mkv'],
  audio: ['wav', 'webm', 'mkv'],
  lora: ['safetensors']
}
export async function pickH3(db: Store, w: BrowserWindow, value: unknown, single = false) {
  const kind = fileTypes.parse(value)
  const dir = kind === 'models'
  const d = await dialog.showOpenDialog(w, {
    title: dir ? '选择 H3 权重根目录' : '添加外部素材',
    properties: dir ? ['openDirectory'] : single ? ['openFile'] : ['openFile', 'multiSelections'],
    filters: dir ? [] : [{ name: kind, extensions: formats[kind] }]
  })
  const files: Asset[] = []
  for (let file of d.filePaths.slice(0, 32)) {
    if (kind === 'models') {
      if (existsSync(join(file, 'h3/processor'))) file = join(file, 'h3')
      validateModels(file, existsSync(join(file, 'transformer/fl2va')) ? 't2va' : 'ref2va')
      knownAdapters(db, file)
    } else if (!formats[kind].includes(extname(file).slice(1).toLowerCase()) || !(await stat(file)).isFile())
      throw Error('不支持的文件')
    files.push(remember(db, kind, file))
  }
  return files
}
const outputError = 'H3 输出文件夹不存在或无法写入，请重新选择文件夹或恢复默认目录'

export async function chooseH3Output(db: Store, w: BrowserWindow, nodeOnly = false) {
  const fallback = join(db.root, 'outputs')
  const result = await dialog.showOpenDialog(w, {
    title: '选择 H3 输出文件夹',
    defaultPath: db.h3OutputDir || fallback,
    properties: ['openDirectory', 'createDirectory']
  })
  const [dir] = result.filePaths
  if (result.canceled || !dir) return false
  try {
    // Only remember a native picker result after checking the same operation used by generation.
    const selected = await realpath(dir)
    const probe = await mkdtemp(join(selected, '.h3-'))
    await rmdir(probe)
    if (nodeOnly) {
      const id = randomUUID()
      db.set('folders', 'video-' + id, selected)
      return { id, path: selected }
    }
    if (selected === (await realpath(fallback))) db.remove('folders', 'h3-output')
    else db.set('folders', 'h3-output', selected)
    return true
  } catch {
    throw Error(outputError)
  }
}
export type GraphMedia = { images: Map<string, Buffer>; videos: Asset[] }
export function checkH3(db: Store, request: H3Request, generated?: GraphMedia) {
  const s = request.settings
  verifiedRunner(db)
  const local = weightFolder(db)
  if (existsSync(join(local, 'processor', 'vocab.txt')) && !db.get('h3Assets', s.models))
    bindWeights(db, local)
  const assets = db.list('h3Assets')
  if (generated)
    for (const id of generated.images.keys())
      assets.push({ id, kind: 'image', name: '蓝图图片', path: id + '.png' })
  if (generated) assets.push(...generated.videos)
  buildH3Args(s, 'check', assets, 'check.' + s.format, request.estimate)
  const root = assets.find((a) => a.id === s.models)!.path
  validateModels(root, s.mode)
  for (const ref of [...s.refs, ...s.loras.filter((l) => l.enabled)])
    if (!generated?.images.has(ref.id) && !existsSync(assets.find((a) => a.id === ref.id)!.path))
      throw Error('外部素材已移动，请重新选择')
  if (!generated) db.set('h3Prefs', 'current', s)
}

const active = new Map<string, { file: string; child: ReturnType<typeof spawn> }>()
const pending = new Set<Promise<string>>()
export function closeH3() {
  if (!pending.size) return
  for (const v of active.values()) v.child.kill()
  return Promise.allSettled([...pending])
}
export async function outputFile(db: Store, id: string, clipId?: string) {
  const entry = db.get('entries', id)
  const e = clipId ? entry?.blueprint?.clips?.find((c) => c.id === clipId) : entry
  if (!e?.video || !e.h3 || e.video !== 'h3-' + e.id + '.' + e.h3.settings.format) throw Error('视频尚未生成')
  const file = join(e.videoFolder ?? join(db.root, 'outputs'), e.video)
  const info = await lstat(file).catch(() => null)
  if (!info?.isFile()) throw Error('找不到原视频，请检查文件是否已移动或输出磁盘是否已连接')
  return { file, size: info.size }
}
// H3 writes into a temporary directory, then finalizes and renames the file.
// Only expose a bounded slice of the active job, never a guest-provided path.
export async function liveChunk(id: string, offset: number) {
  const job = active.get(id)
  if (!job) return null
  const parent = dirname(job.file)
  const prefix = basename(job.file) + '.tmp.'
  const tmp = (await readdir(parent, { withFileTypes: true })).find(
    (d) => d.isDirectory() && d.name.startsWith(prefix) && /^\d+\.\d+$/.test(d.name.slice(prefix.length))
  )
  if (!tmp) return null
  const path = join(parent, tmp.name, 'video')
  if (!(await lstat(path).catch(() => null))?.isFile()) return null
  const handle = await open(path, 'r').catch(() => null)
  if (!handle) return null
  try {
    const n = Math.min(1024 * 1024, (await handle.stat()).size - offset)
    if (n <= 0) return null
    const buf = Buffer.alloc(n)
    const { bytesRead } = await handle.read(buf, 0, n, offset)
    return buf.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
}
function summary(line: string) {
  if (line.startsWith('merging ')) return '合并外部 LoRA 权重'
  if (line === 'loading text_encoder/text_encoder') return '正在加载文本编码器并处理提示词'
  if (line === 'loading audio_vae/decoder') return '正在解码立体声'
  if (line === 'loading vae/decoder') return '正在解码视频'
  if (line.startsWith('loading transformer/')) return '正在加载视频生成模型'
  if (/^DiT \d+\//.test(line)) return line.replace('DiT ', '视频采样 · ')
  if (line.startsWith('loading ')) return '载入 · ' + line.slice(8)
  if (line.startsWith('DiT ') || line.startsWith('video VAE ') || line.startsWith('FL2VA segment '))
    return line
  if (line.startsWith('conditioning ')) return '提示词编码完成 · ' + line.slice(13)
  if (line.startsWith('Estimated selected peak')) return line.replace('Estimated selected peak', '预计峰值')
  if (line.startsWith('LoRA ')) return line
  if (line.startsWith('canvas ')) return line.slice(7)
  return ''
}
export async function executeH3(...args: Parameters<typeof runH3>) {
  const job = runH3(...args)
  pending.add(job)
  try {
    return await job
  } finally {
    pending.delete(job)
  }
}
async function runH3(
  db: Store,
  task: Entry,
  prompt: string,
  signal: AbortSignal,
  notify: () => void,
  generated?: GraphMedia
) {
  const { settings: s, estimate } = task.h3!
  const name = 'h3-' + task.id + '.' + s.format
  const dir = task.videoFolder ?? join(db.root, 'outputs')
  const tmp = await mkdtemp(join(db.root, 'temp', 'h3-'))
  let stage: string | undefined
  const lines: string[] = [],
    plan: string[] = []
  let last = ''
  const save = (text: string) => {
    task.text = text
    notify()
  }
  try {
    signal.throwIfAborted()
    // Isolate the encoder's temporary files. Never scan or recursively clean the user's directory.
    if (!estimate) {
      stage = await mkdtemp(join(dir, '.h3-')).catch(() => {
        throw Error(outputError)
      })
    }
    const output = join(stage ?? tmp, 'video.' + s.format)
    const assets = db.list('h3Assets')
    if (generated)
      for (const [id, png] of generated.images) {
        signal.throwIfAborted()
        const path = join(tmp, id + '.png')
        await writeFile(path, png, { flag: 'wx', signal })
        assets.push({ id, path, kind: 'image', name: '蓝图图片' })
      }
    if (generated) assets.push(...generated.videos)
    const args = buildH3Args(s, prompt, assets, output, estimate)
    signal.throwIfAborted()
    save(estimate ? '正在预估内存与显存' : '正在初始化 H3 · Vulkan')
    await new Promise<void>((ok, fail) => {
      const child = spawn(verifiedRunner(db), args, {
        cwd: tmp,
        windowsHide: true,
        shell: false,
        stdio: ['ignore', 'ignore', 'pipe'],
        env: { ...process.env, TEMP: tmp, TMP: tmp }
      })
      active.set(task.id, { file: output, child })
      const cancel = () => {
        child.kill()
      }
      signal.addEventListener('abort', cancel, { once: true })
      const input = createInterface({ input: child.stderr })
      input.on('line', (raw) => {
        const line = raw.trim().slice(0, 600)
        if (!line || line.startsWith('prompt =') || prompt.includes(line)) return
        lines.push(line)
        if (lines.length > 4) lines.shift()
        if (
          /^(Estimated |Memory budget|Text encoder |DiT core |Video VAE |Audio VAE |LoRA sampling|canvas )/.test(
            line
          ) &&
          plan.length < 32
        )
          plan.push(line)
        const status = summary(line)
        if (status && status !== last && !signal.aborted) {
          last = status
          save(status)
        }
      })
      child.on('error', fail)
      child.once('close', (code) => {
        signal.removeEventListener('abort', cancel)
        if (signal.aborted) fail(Error('已取消'))
        else if (code !== 0) fail(Error('H3 退出 ' + code + ' · ' + lines.join('\n')))
        else ok()
      })
    })
    signal.throwIfAborted()
    if (estimate) return plan.join('\n') || lines.join('\n')
    const file = await lstat(output)
    if (!file.isFile() || !file.size) throw Error('H3 未写出视频')
    const target = join(dir, name)
    if (existsSync(target)) throw Error('输出视频已存在，未覆盖原文件')
    signal.throwIfAborted()
    await rename(output, target)
    task.video = name
    return s.width + ' × ' + s.height + ' · ' + outputFrames(s) + ' 帧 · 24 fps · ' + s.format.toUpperCase()
  } finally {
    active.delete(task.id)
    await rm(tmp, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
    if (stage) await rm(stage, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
  }
}
