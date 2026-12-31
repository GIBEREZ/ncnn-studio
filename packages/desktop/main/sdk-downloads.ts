import { createHash, randomUUID } from 'node:crypto'
import { constants, createReadStream, existsSync, lstatSync } from 'node:fs'
import { mkdir, link, copyFile, open, unlink, mkdtemp, rename, rm } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { Worker } from 'node:worker_threads'
import {
  describePackage,
  latestPage,
  packageUrl,
  parseReleaseApi,
  parseReleasePage,
  sdkName,
  sdkRelease,
  type SdkState,
  type SdkProgress,
  type SdkAsset,
  type Release
} from '../../protocol/sdks'
import bundled from './sdk-release.json'
import type { Store } from './store'

const maxBytes = 512 * 1024 * 1024
const initial = sdkRelease.parse(bundled)
type Fetcher = (url: string, signal: AbortSignal) => Promise<Response>
async function metadata(response: Response) {
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => {})
    throw Error('官方清单暂不可用')
  }
  const reader = response.body.getReader()
  const data: Uint8Array[] = []
  let length = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      length += value.length
      if (length > 4 * 1024 * 1024) throw Error('发布清单过大')
      data.push(value)
    }
    return Buffer.concat(data).toString('utf8')
  } finally {
    await reader.cancel().catch(() => {})
  }
}
export async function fetchLatest(fetcher: Fetcher, signal: AbortSignal): Promise<Release> {
  const get = (url: string) => fetcher(url, AbortSignal.any([signal, AbortSignal.timeout(20000)]))
  try {
    const json = await metadata(await get('https://api.github.com/repos/Tencent/ncnn/releases/latest'))
    return parseReleaseApi(JSON.parse(json))
  } catch {
    signal.throwIfAborted()
    // Public, anonymous API requests can be rate limited. The GitHub release
    // page exposes the same immutable filenames and SHA-256 digests.
    const page = await get(latestPage)
    // Chromium's fetch response can omit the URL after following redirects.
    const body = await metadata(page)
    const version =
      /^https:\/\/github\.com\/Tencent\/ncnn\/releases\/tag\/(\d{8})$/.exec(page.url)?.[1] ??
      /(?:src|content)="(?:https:\/\/github\.com)?\/Tencent\/ncnn\/releases\/(?:expanded_assets|tag)\/(\d{8})"/.exec(
        body
      )?.[1]
    if (!version || !page.ok) throw Error('无法识别腾讯 ncnn 正式版本')
    const html = await metadata(
      await get('https://github.com/Tencent/ncnn/releases/expanded_assets/' + version)
    )
    return parseReleasePage(version, html)
  }
}
async function verify(file: string, asset: SdkAsset, signal: AbortSignal) {
  const stat = lstatSync(file)
  if (!stat.isFile() || stat.size > maxBytes) throw Error('预编译包路径或大小异常')
  const hash = createHash('sha256')
  for await (const bytes of createReadStream(file, { signal })) hash.update(bytes)
  if (hash.digest('hex') !== asset.sha256)
    throw Error('本地 ZIP 与官方 SHA-256 不符，请先将该文件移出下载目录再重试')
}
export class SdkDownloads {
  private readonly root: string
  private progress?: SdkProgress
  private abort?: AbortController
  private pending?: Promise<void>
  private message?: string
  private error?: string
  constructor(
    private db: Store,
    private fetcher: Fetcher
  ) {
    this.root = join(db.root, 'sdks')
  }
  private catalogs() {
    const list = new Map<string, Release>([[initial.tag, initial]])
    for (const row of this.db.list('sdkReleases')) {
      const parsed = sdkRelease.safeParse(row)
      if (parsed.success && !list.has(parsed.data.tag)) list.set(parsed.data.tag, parsed.data)
    }
    return [...list.values()].sort((a, b) => b.tag.localeCompare(a.tag))
  }
  private find(value: unknown) {
    const name = sdkName.parse(value)
    const asset = this.catalogs()
      .flatMap((r) => r.assets)
      .find((a) => a.name === name)
    if (!asset) throw Error('请选择官方清单中的预编译包')
    return asset
  }
  private path(name: string) {
    const dir = join(this.root, describePackage(name).version)
    for (const p of [this.root, dir])
      if (existsSync(p) && !lstatSync(p).isDirectory()) throw Error('下载目录不能使用文件或链接')
    return join(dir, name)
  }
  private present(asset: SdkAsset) {
    const saved = this.db.get('sdkFiles', asset.name)
    if (!saved || saved.sha256 !== asset.sha256) return false
    const st = lstatSync(this.path(asset.name), { throwIfNoEntry: false })
    return !!st?.isFile() && st.size === saved.bytes && st.mtimeMs === saved.modified
  }
  state(): SdkState {
    const releases = this.catalogs()
    const downloaded = releases.flatMap((r) => r.assets.filter((a) => this.present(a)).map((a) => a.name))
    return {
      root: this.root,
      releases,
      downloaded,
      progress: this.progress,
      error: this.error,
      message: this.message
    }
  }
  reveal(value: unknown) {
    const asset = this.find(value)
    if (!existsSync(this.path(asset.name))) throw Error('未找到本地 ZIP')
    return this.path(asset.name)
  }
  private async run(
    name: string,
    stage: SdkProgress['stage'],
    work: (p: SdkProgress, signal: AbortSignal) => Promise<string>
  ) {
    if (this.pending) throw Error('已有下载或接入任务，请稍候')
    const ctrl = (this.abort = new AbortController())
    const p: SdkProgress = (this.progress = { name, stage, bytes: 0, total: 0 })
    this.message = this.error = undefined
    const pending = Promise.resolve()
      .then(() => work(p, ctrl.signal))
      .then(
        (msg) => {
          this.message = msg
        },
        (error) => {
          if (ctrl.signal.aborted) this.message = '已取消'
          else this.error = error instanceof Error ? error.message.slice(0, 320) : '操作失败，请重试'
        }
      )
      .finally(() => {
        this.abort = undefined
        this.pending = undefined
        this.progress = undefined
      })
    this.pending = pending
    await pending
  }
  cancel() {
    if (this.progress?.stage !== 'build' && this.progress?.stage !== 'extract') this.abort?.abort()
  }
  close() {
    this.cancel()
    return this.pending
  }
  refresh() {
    return this.run('', 'refresh', async (_, signal) => {
      const release = await fetchLatest(this.fetcher, signal).catch(() => {
        throw Error('GitHub 清单更新失败，仍可使用现有版本。请检查网络后重试。')
      })
      signal.throwIfAborted()
      const cached = this.catalogs().find((r) => r.tag === release.tag)
      if (cached) {
        for (const old of cached.assets)
          if (!release.assets.some((a) => a.name === old.name && a.sha256 === old.sha256))
            throw Error('同一版本的官方文件或校验值发生变化，已保留原清单')
      } else this.db.set('sdkReleases', release.tag, release)
      return '已核对官方发布版本 ' + release.tag
    })
  }
  download(value: unknown) {
    const asset = this.find(value)
    return this.run(asset.name, 'download', async (p, signal) => {
      const file = this.path(asset.name)
      await mkdir(dirname(file), { recursive: true })
      if (existsSync(file)) {
        p.stage = 'verify'
        await verify(file, asset, signal)
      } else {
        await this.transfer(asset, file, p, signal)
      }
      signal.throwIfAborted()
      const st = lstatSync(file)
      this.db.set('sdkFiles', asset.name, {
        name: asset.name,
        sha256: asset.sha256,
        bytes: st.size,
        modified: st.mtimeMs
      })
      return '已通过 SHA-256 校验 · ' + asset.name
    })
  }
  private async transfer(asset: SdkAsset, file: string, p: SdkProgress, signal: AbortSignal) {
    const tmp = file + '.' + randomUUID() + '.part'
    const time = new AbortController()
    const network = AbortSignal.any([signal, time.signal])
    const hash = createHash('sha256')
    let timer: NodeJS.Timeout | undefined
    const reset = () => {
      clearTimeout(timer)
      timer = setTimeout(() => time.abort(), 60000)
    }
    const handle = await open(tmp, 'wx')
    try {
      try {
        reset()
        const response = await this.fetcher(packageUrl(asset.name), network).catch(() => {
          throw Error('无法连接 GitHub，请检查网络后重试')
        })
        if (response.status !== 200 || !response.body) {
          await response.body?.cancel().catch(() => {})
          throw Error('GitHub 下载失败 · HTTP ' + response.status)
        }
        p.total = Number(response.headers.get('content-length') || 0)
        if (!Number.isSafeInteger(p.total) || p.total < 0 || p.total > maxBytes)
          throw Error('文件超过 512 MiB 或大小无效')
        const reader = response.body.getReader()
        for (;;) {
          const { done, value } = await reader.read().catch(() => {
            throw Error('下载中断，请重试')
          })
          if (done) break
          reset()
          signal.throwIfAborted()
          p.bytes += value.length
          if (p.bytes > maxBytes || (p.total && p.bytes > p.total)) throw Error('下载大小超过预期')
          hash.update(value)
          await handle.writeFile(value)
        }
        clearTimeout(timer)
        if (!p.bytes || (p.total && p.bytes !== p.total)) throw Error('文件下载不完整，请重试')
        p.stage = 'verify'
        if (hash.digest('hex') !== asset.sha256) throw Error('SHA-256 校验失败，已丢弃本次下载')
        await handle.sync()
      } catch (error) {
        if (time.signal.aborted) throw Error('下载超时，请检查网络后重试')
        throw error
      } finally {
        clearTimeout(timer)
        time.abort()
        await handle.close()
      }
      signal.throwIfAborted()
      // Publish only a fully synced, verified file. Never overwrite an existing ZIP.
      try {
        await link(tmp, file)
      } catch (e) {
        // Some portable filesystems (e.g. exFAT) have no hard links.
        if (
          !['EPERM', 'ENOTSUP', 'ENOSYS', 'EINVAL', 'EXDEV'].includes((e as NodeJS.ErrnoException).code ?? '')
        )
          throw e
        await copyFile(tmp, file, constants.COPYFILE_EXCL)
      }
    } finally {
      await unlink(tmp).catch(() => {})
    }
  }
  attachable(value: unknown) {
    const asset = this.find(value)
    if (!describePackage(asset.name).windows || process.platform !== 'win32' || process.arch !== 'x64')
      throw Error('本机只可接入 Windows x64 预编译包')
    if (!this.present(asset)) throw Error('请先下载并校验预编译包')
    return asset
  }
  attach(value: unknown, build: (path: string) => Promise<void>) {
    const asset = this.attachable(value)
    return this.run(asset.name, 'verify', async (p, signal) => {
      const file = this.path(asset.name)
      signal.throwIfAborted()
      p.stage = 'extract'
      const folder = join(dirname(file), asset.name.slice(0, -4))
      const stage = await mkdtemp(join(dirname(file), '.extract-'))
      try {
        await new Promise<void>((ok, fail) => {
          const worker = new Worker(join(__dirname, 'sdk-unpack.js'), {
            workerData: { file, asset, stage, folder }
          })
          worker.once('error', fail)
          worker.once('exit', (code) => (code === 0 ? ok() : fail(Error('解压 SDK 失败'))))
        })
        if (!existsSync(folder)) await rename(stage, folder)
      } finally {
        await rm(stage, { recursive: true, force: true, maxRetries: 3 })
      }
      p.stage = 'build'
      await build(join(folder, 'x64'))
      return '已接入并自检。请在已配置环境中选择要使用的设备。'
    })
  }
}
