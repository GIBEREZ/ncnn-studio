import { useEffect, useState } from 'react'
import {
  CheckCircle2,
  Download,
  FileArchive,
  FolderOpen,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
  TriangleAlert
} from 'lucide-react'
import { api, perform, Modal, problem, useUI } from './ui'
import { describePackage, type SdkState, type SdkProgress } from '../../protocol/sdks'
import './sdk-packages.css'

const stages: Record<SdkProgress['stage'], string> = {
  refresh: '正在核对 GitHub 正式版',
  download: '正在下载',
  verify: '正在校验 SHA-256',
  extract: '正在校验并提取 Windows x64 SDK',
  build: '正在构建适配器并自检'
}
const mib = (n: number) => (n / 1048576).toFixed(1) + ' MiB'
export function SdkPackages({ disabled }: { disabled: boolean }) {
  const { s } = useUI()
  const [open, toggle] = useState(false)
  const [state, set] = useState<SdkState>()
  const [version, choose] = useState('')
  const [windows, platform] = useState(true)
  const [variant, select] = useState('windows-vs2022')
  const [action, working] = useState(false)
  const progress = state?.progress
  const busy = !!progress || action
  useEffect(() => {
    let stop = false,
      timer = 0
    async function read() {
      try {
        const v = (await api.perform('sdkState')) as SdkState
        if (stop) return
        set(v)
        if (v.progress || action) timer = window.setTimeout(read, 300)
      } catch (error) {
        if (!stop) problem(error)
      }
    }
    void read()
    return () => {
      stop = true
      clearTimeout(timer)
    }
  }, [open, action])
  async function start(op: string, name?: string) {
    if (busy) return
    working(true)
    try {
      await perform(op, name)
      if (op === 'sdkRefresh') choose('')
    } finally {
      working(false)
    }
  }
  const release = state?.releases.find((r) => r.tag === version) ?? state?.releases[0]
  const all = (release?.assets ?? []).map((a) => ({ ...a, ...describePackage(a.name) }))
  const targets = [
    ...new Map(all.filter((a) => a.windows === windows).map((a) => [a.target, a])).values()
  ].sort((a, b) => b.target.localeCompare(a.target))
  const selected = targets.find((t) => t.target === variant) ?? targets[0]
  const assets = all
    .filter((a) => a.target === selected?.target)
    .sort((a, b) => Number(a.shared) - Number(b.shared))
  const loaded = state?.downloaded ?? []
  const ratio = progress?.total ? Math.floor((progress.bytes / progress.total) * 100) : undefined
  return (
    <>
      <button className="primary" disabled={disabled} onClick={() => toggle(true)}>
        {progress ? <LoaderCircle className="spin" /> : <Download />}
        {progress ? stages[progress.stage] + (ratio === undefined ? '' : ' ' + ratio + '%') : '下载预编译包'}
      </button>
      {open && (
        <Modal title="下载 ncnn 预编译包" wide close={() => toggle(false)}>
          <div className="sdkPane">
            <div className="line wrap sdkSource">
              <div className="grow">
                <strong>Tencent / ncnn</strong>
                <p>内置 CPU 可直接使用。下载 SDK 不会更改当前推理设备。</p>
              </div>
              <select
                aria-label="发布版本"
                value={release?.tag ?? ''}
                disabled={busy}
                onChange={(event) => choose(event.target.value)}
              >
                {state?.releases.map((r) => (
                  <option key={r.tag} value={r.tag}>
                    {r.tag}
                  </option>
                ))}
              </select>
              <button className="btn" disabled={busy} onClick={() => start('sdkRefresh')}>
                <RefreshCw />
                刷新版本
              </button>
            </div>
            <div className="sdkPick">
              <div className="sdkSystem" aria-label="目标系统">
                <button
                  aria-pressed={windows}
                  disabled={busy}
                  onClick={() => {
                    platform(true)
                    select('windows-vs2022')
                  }}
                >
                  Windows
                </button>
                <button
                  aria-pressed={!windows}
                  disabled={busy}
                  onClick={() => {
                    platform(false)
                    select('ubuntu-2404')
                  }}
                >
                  Linux / Ubuntu
                </button>
              </div>
              <div className="sdkTargets">
                {targets.map((t) => (
                  <button
                    key={t.target}
                    aria-pressed={selected?.target === t.target}
                    disabled={busy}
                    onClick={() => select(t.target)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <p>
                {windows
                  ? '包含 CPU 与 Vulkan 支持。接入 x64 需本机安装 CMake 和兼容的 Visual Studio C++ 工具链。'
                  : '包含 CPU 与 Vulkan 支持。保留原始 ZIP，请在对应的 Linux 系统上解压使用。'}
              </p>
            </div>
            <section className="sdkList">
              {assets.map((a) => {
                const saved = loaded.includes(a.name)
                const root = [state?.root, a.version, a.name.slice(0, -4), 'x64']
                  .join('/')
                  .replaceAll('\\', '/')
                const attached = s.envs.some((e) => e.root.replaceAll('\\', '/') === root)
                return (
                  <article key={a.name}>
                    <div className="line wrap">
                      <span className="tile">
                        <FileArchive />
                      </span>
                      <div className="grow">
                        <h3>
                          {a.shared ? '动态库' : '静态库'} <small>{a.size}</small>
                          {saved && (
                            <em>
                              <ShieldCheck />
                              已校验
                            </em>
                          )}
                        </h3>
                        <small>{a.name}</small>
                      </div>
                      {saved ? (
                        <>
                          <button
                            className="btn"
                            title="打开文件位置"
                            onClick={() => perform('sdkShow', a.name)}
                          >
                            <FolderOpen />
                            打开位置
                          </button>
                          {windows &&
                            (attached ? (
                              <small>已接入 x64</small>
                            ) : (
                              <button
                                className="primary"
                                disabled={busy || disabled}
                                onClick={() => start('sdkAttach', a.name)}
                              >
                                接入 x64
                              </button>
                            ))}
                        </>
                      ) : (
                        <button
                          className="btn"
                          disabled={busy}
                          aria-label={'下载' + (a.shared ? '动态库' : '静态库')}
                          onClick={() => start('sdkDownload', a.name)}
                        >
                          <Download />
                          {progress?.name === a.name ? '下载中' : '下载'}
                        </button>
                      )}
                    </div>
                    <details>
                      <summary>SHA-256</summary>
                      <code>{a.sha256}</code>
                    </details>
                  </article>
                )
              })}
              {!assets.length && <p>当前版本暂未提供该平台的官方包。</p>}
            </section>
            {progress ? (
              <div className="sdkStatus" role="status">
                <div className="line">
                  <LoaderCircle className="spin" />
                  <b className="grow">{stages[progress.stage]}</b>
                  {progress.stage === 'download' && (
                    <span>
                      {mib(progress.bytes)}
                      {progress.total > 0 ? ' / ' + mib(progress.total) + ' · ' + ratio + '%' : ''}
                    </span>
                  )}
                  {!['build', 'extract'].includes(progress.stage) && (
                    <button className="btn compact" onClick={() => perform('sdkCancel')}>
                      取消
                    </button>
                  )}
                </div>
                {progress.stage === 'download' && <progress max={100} value={ratio} />}
                <small>{progress.name}　关闭此面板后任务继续</small>
              </div>
            ) : state?.error || state?.message ? (
              <div className="sdkStatus line" role="status">
                {state.error ? <TriangleAlert /> : <CheckCircle2 />}
                {state.error || state.message}
              </div>
            ) : null}
            <small className="sdkFoot">
              只在刷新或下载时访问 GitHub，下载后核对官方 SHA-256。
              <br />
              保存到 {state?.root}
              {release && '\\' + release.tag}
            </small>
          </div>
        </Modal>
      )}
    </>
  )
}
