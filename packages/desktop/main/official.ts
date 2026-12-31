import { session, type Session } from 'electron'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { lstat, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { unzipSync } from 'fflate'
import { sdkEndpoint } from '../../protocol/sdks'
import { manifest } from '../../protocol'
import { h3Id } from '../../protocol/h3'
import { h3Folder, h3Hash, inspectProject, modId, upstreamRunner } from './projects'
import { copyTree } from './content'
import type { Store } from './store'

export const upstream = 'https://github.com/nihui/h3-ncnn-vulkan'
const revision = 'd91ad3f7e91391324f3dfdfb5fb96c1c5e41735f'
const release = '20261222'
const name = 'h3-ncnn-vulkan-' + release + '-windows'
const windows = upstream + '/releases/download/' + release + '/' + name + '.zip'
const sources = 'https://codeload.github.com/nihui/h3-ncnn-vulkan/zip/' + revision
export const example = manifest.parse({
  id: h3Id,
  name: 'MiniMax H3 Vulkan',
  version: '1.0.1',
  author: 'nihui',
  sdkVersion: 1,
  mode: 'workspace',
  permissions: [],
  description: '使用本机 h3-ncnn-vulkan 生成带立体声音轨的视频。支持文本、关键帧、多模态参考和外部 LoRA。',
  license: 'Apache-2.0'
})
export const weightOrigins = {
  modelscope: 'https://www.modelscope.cn/models/nihuisyzl/h3-ncnn/resolve/master/h3/',
  huggingface: 'https://huggingface.co/nihui-szyl/h3-ncnn/resolve/main/h3/'
}
function allowed(input: string) {
  if (!URL.canParse(input)) return false
  const url = new URL(input)
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false
  if (
    input === windows ||
    input === sources ||
    Object.values(weightOrigins).some((prefix) => input.startsWith(prefix))
  )
    return true
  const host = url.hostname
  return (
    (host.endsWith('.githubusercontent.com') && sdkEndpoint(input)) ||
    (host === 'huggingface.co' && url.pathname.startsWith('/api/resolve-cache/models/nihui-szyl/h3-ncnn/')) ||
    host.endsWith('.hf.co') ||
    host.endsWith('.huggingface.co') ||
    host === 'modelscope.cn' ||
    host.endsWith('.modelscope.cn') ||
    host.endsWith('.modelscope.com') ||
    host.endsWith('.aliyuncs.com')
  )
}
// The only initial addresses are fixed registry entries. Redirects stay in a
// separate cookie-free session, and every file is pinned by digest.
let isolated: Session | undefined
export function officialGet(url: string, signal: AbortSignal, offset = 0) {
  if (!allowed(url)) throw Error('未知的项目来源')
  if (!isolated) {
    isolated = session.fromPartition('studio-official-projects', { cache: false })
    isolated.webRequest.onBeforeRequest((req, reply) => reply({ cancel: !allowed(req.url) }))
  }
  return isolated.fetch(url, {
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'follow',
    signal,
    headers: offset ? { Range: 'bytes=' + offset + '-' } : {}
  })
}
async function archive(url: string, hash: string, signal: AbortSignal) {
  const r = await officialGet(url, AbortSignal.any([signal, AbortSignal.timeout(180000)]))
  if (!r.ok || !r.body) throw Error('GitHub 下载失败 · HTTP ' + r.status)
  const reader = r.body.getReader(),
    parts: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      total += value.length
      if (total > 32 * 1024 * 1024) throw Error('上游归档超出限制')
      parts.push(value)
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  const bytes = Buffer.concat(parts)
  if (createHash('sha256').update(bytes).digest('hex') !== hash)
    throw Error('上游归档与登记的版本不符，请载入本地项目或更新 Studio')
  return bytes
}
async function extract(root: string, zip: Uint8Array, prefix: string, source: boolean, signal: AbortSignal) {
  let bytes = 0
  const files = unzipSync(zip, {
    filter: (f) => {
      if (!f.name.startsWith(prefix + '/') || f.name.endsWith('/')) return false
      const path = f.name.slice(prefix.length + 1)
      if (!/^[a-zA-Z0-9_.\-/]+$/.test(path) || path.split('/').some((p) => !p || p === '.' || p === '..'))
        throw Error('归档路径无效')
      if (
        source
          ? !/^(src\/|LICENSE$|README\.md$|\.gitmodules$)/.test(path)
          : !/^((?:share\/licenses\/)|h3-ncnn-vulkan\.exe$)/.test(path)
      )
        return false
      bytes += f.originalSize
      if (bytes > 64 * 1024 * 1024) throw Error('项目解压大小超限')
      return true
    }
  })
  for (const [path, data] of Object.entries(files)) {
    signal.throwIfAborted()
    const file = path.slice(prefix.length + 1)
    const out = join(root, file === 'h3-ncnn-vulkan.exe' ? 'bin/' + file : file)
    await mkdir(dirname(out), { recursive: true })
    await writeFile(out, data, { flag: 'wx' })
  }
}
export function localExample(db: Store) {
  return existsSync(join(h3Folder(db), 'manifest.json'))
}
export async function pullExample(db: Store, signal: AbortSignal) {
  const root = h3Folder(db)
  if (localExample(db)) return inspectProject(root)
  const temp = await mkdtemp(join(dirname(root), '.studio-pull-'))
  try {
    const dir = join(temp, 'mod_' + modId)
    await extract(
      dir,
      await archive(sources, '879f1646af11a1a88a692a5f79a16549ae55b1f5d9ec79779e0853ed654f854c', signal),
      'h3-ncnn-vulkan-' + revision,
      true,
      signal
    )
    await extract(
      dir,
      await archive(windows, 'b20528d369dd4dc57709665dbac0e589804d1e4d275450e578a5dc2d436641b4', signal),
      name,
      false,
      signal
    )
    // Generate the SDK entry locally. The upstream project supplies the native business code.
    const capability = example.id.split('.')[1]
    const entry = 'export default (ctx: StudioInput) => ({ ' + capability + ': { prompt: ctx.prompt } })\n'
    await writeFile(join(dir, 'main.ts'), entry)
    await writeFile(join(dir, 'manifest.json'), JSON.stringify(example, null, 2))
    await writeFile(
      join(dir, 'project.json'),
      JSON.stringify(
        {
          format: 1,
          mod: modId,
          model: modId,
          upstream,
          revision,
          release,
          runner: upstreamRunner,
          package: h3Hash
        },
        null,
        2
      )
    )
    const pkg = await inspectProject(dir)
    if (pkg.hash !== h3Hash) throw Error('项目描述和已登记摘要不一致')
    signal.throwIfAborted()
    if (!existsSync(root)) await rename(dir, root)
    else {
      if (!(await lstat(root)).isDirectory()) throw Error('目标目录无效')
      await copyTree(dir, root)
    }
    return pkg
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}
