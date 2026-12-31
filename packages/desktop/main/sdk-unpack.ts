import { workerData } from 'node:worker_threads'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { unzipSync } from 'fflate'
import type { SdkAsset } from '../../protocol/sdks'

// Re-read and verify the exact bytes used for extraction in a worker. The
// original ZIP stays intact. Only regular files under the x64 SDK are written.
const { asset, file, stage, folder } = workerData as {
  file: string
  asset: SdkAsset
  stage: string
  folder: string
}
if (!lstatSync(file).isFile() || lstatSync(file).size > 512 * 1024 * 1024) throw Error('请重新校验 SDK 文件')
const zip = readFileSync(file)
if (createHash('sha256').update(zip).digest('hex') !== asset.sha256)
  throw Error('预编译包已发生变化，请重新下载')
const prefix = asset.name.slice(0, -4) + '/x64/'
const paths = new Set<string>()
let bytes = 0
const files = unzipSync(zip, {
  filter: (entry) => {
    if (!entry.name.startsWith(prefix) || entry.name.endsWith('/')) return false
    const path = entry.name.slice(prefix.length)
    if (!/^(bin|lib|include|share)\//.test(path)) return false
    if (
      path
        .split('/')
        .some(
          (part) =>
            !/^[a-z0-9_+.-]+$/i.test(part) ||
            part.endsWith('.') ||
            /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part)
        )
    )
      throw Error('无效的 SDK 路径')
    bytes += entry.originalSize
    if (bytes > 768 * 1024 * 1024 || paths.size >= 8000 || paths.has(path.toLowerCase()))
      throw Error('SDK 超出解压限制或包含重复路径')
    paths.add(path.toLowerCase())
    return true
  }
})
if (
  !paths.has('lib/cmake/ncnn/ncnnconfig.cmake') ||
  !paths.has('include/ncnn/net.h') ||
  !paths.has('lib/ncnn.lib')
)
  throw Error('压缩包缺少 x64 NCNN SDK')
const existing = existsSync(folder)
if (existing) {
  const altered = () => Error('已解压的 SDK 有变化，请将原解压目录移走再重试')
  if (!lstatSync(folder).isDirectory() || !lstatSync(join(folder, 'x64')).isDirectory()) throw altered()
  function check(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) check(path)
      else if (
        !entry.isFile() ||
        !paths.delete(
          path
            .slice(join(folder, 'x64').length + 1)
            .replaceAll('\\', '/')
            .toLowerCase()
        )
      )
        throw altered()
    }
  }
  check(join(folder, 'x64'))
  if (paths.size) throw altered()
}
for (const [name, data] of Object.entries(files)) {
  const target = join(existing ? folder : stage, 'x64', name.slice(prefix.length))
  if (existing) {
    if (lstatSync(target).size !== data.length || !readFileSync(target).equals(data))
      throw Error('已解压的 SDK 校验失败，请先移走解压目录')
  } else {
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, data, { flag: 'wx' })
  }
}
