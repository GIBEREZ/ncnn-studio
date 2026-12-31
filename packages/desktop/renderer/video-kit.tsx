import { switchMode } from '../../protocol/blueprint'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Cpu,
  MonitorCog,
  MemoryStick,
  HardDrive,
  FolderOpen,
  Download,
  Plus,
  X,
  Clapperboard,
  Play,
  RotateCcw,
  Trash2,
  LoaderCircle,
  Square,
  Shuffle,
  SlidersHorizontal,
  PanelRightClose
} from 'lucide-react'
import { api, useUI, perform, toast, start, formatDate, go } from './ui'
import { taskActive, type Entry, type Request } from '../../protocol'
import {
  h3Defaults,
  h3Settings,
  outputFrames,
  type Meters,
  type H3Settings,
  type FileType,
  type Asset,
  type H3Library
} from '../../protocol/h3'
import './video-kit.css'
import { ModelManager } from './model-manager'
import { h3Id } from '../../protocol/h3'

const percent = (n?: number) => (n === undefined ? '—' : Math.round(n) + '%')
const gb = (n: number) => (n / 1073741824).toFixed(1)
const speed = (n?: number) => (n === undefined ? '—' : (n / 1048576).toFixed(1))
function Resources() {
  const [m, set] = useState<Meters>()
  useEffect(() => {
    let closed = false,
      timer = 0
    async function refresh() {
      try {
        const v = (await api.perform('h3Meters')) as Meters
        if (!closed) set(v)
      } catch {
        if (!closed) set(undefined)
      }
      if (!closed) timer = window.setTimeout(refresh, 1000)
    }
    void refresh()
    return () => {
      closed = true
      clearTimeout(timer)
    }
  }, [])
  const ram = m ? (100 * m.memory) / m.total : undefined
  const storage = m ? 100 * (1 - m.disk / m.capacity) : undefined
  const stats = [
    { icon: Cpu, label: 'CPU', pct: m?.cpu, caption: '系统总占用' },
    {
      icon: MonitorCog,
      label: 'GPU',
      pct: m?.gpu,
      caption: m?.gpuTotal
        ? '显存 ' + gb(m.gpuMemory!) + ' / ' + gb(m.gpuTotal) + ' GB'
        : m?.gpuName || '等待 GPU 计数器',
      title: m?.gpuName
    },
    {
      icon: MemoryStick,
      label: '内存',
      pct: ram,
      caption: m ? gb(m.memory) + ' / ' + gb(m.total) + ' GB' : '—'
    },
    {
      icon: HardDrive,
      label: '硬盘 ' + (m?.drive ?? ''),
      pct: storage,
      caption: '读 ' + speed(m?.read) + '  写 ' + speed(m?.write) + ' MB/s',
      title: m ? '可用 ' + gb(m.disk) + ' / ' + gb(m.capacity) + ' GB' : ''
    }
  ]
  return (
    <section className="hMeters" aria-label="实时资源">
      {stats.map(({ icon: Icon, label, pct, caption, title }) => (
        <div key={label} title={title}>
          <div>
            <Icon />
            {label}
            {Icon === HardDrive && m && <span className="hFree">余 {gb(m.disk)} GB</span>}
            <b>{percent(pct)}</b>
          </div>
          <i>
            <span style={{ width: (pct ?? 0) + '%' }} />
          </i>
          <small>{caption}</small>
        </div>
      ))}
    </section>
  )
}

// h3-ncnn-vulkan only opens the WebM muxer during VAE decode. Poll the active
// writer until it publishes bytes, then yield to the finalized seekable file.
function Live({ id }: { id: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const type = 'video/webm; codecs="vp9,opus"'
    if (!MediaSource.isTypeSupported(type)) return
    const video = ref.current!,
      media = new MediaSource()
    const url = URL.createObjectURL(media)
    let closed = false,
      timer = 0,
      offset = 0
    function stop() {
      closed = true
      clearTimeout(timer)
      setVisible(false)
    }
    media.addEventListener(
      'sourceopen',
      () => {
        if (closed) return
        let buffer: SourceBuffer
        try {
          buffer = media.addSourceBuffer(type)
        } catch {
          return
        }
        buffer.addEventListener('error', stop)
        async function pump() {
          if (closed || media.readyState !== 'open') return
          try {
            if (!buffer.updating) {
              const chunk = (await api.perform('h3Live', { id, offset })) as Uint8Array | null
              if (closed) return
              if (chunk?.length) {
                buffer.appendBuffer(new Uint8Array(chunk))
                offset += chunk.length
              }
            }
            timer = window.setTimeout(pump, offset ? 100 : 450)
          } catch {
            stop()
          }
        }
        void pump()
      },
      { once: true }
    )
    video.src = url
    return () => {
      closed = true
      clearTimeout(timer)
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(url)
    }
  }, [id])
  return (
    <video
      ref={ref}
      muted
      autoPlay
      playsInline
      controls
      hidden={!visible}
      onPlaying={() => setVisible(true)}
      onError={() => setVisible(false)}
    />
  )
}
function Estimate({ text }: { text: string }) {
  const peak = text.match(/Estimated selected peak RAM (\d+) MiB, VRAM (\d+) MiB/)
  const rows = Array.from(
    text.matchAll(
      /^(Text encoder|Video VAE decode \+ media|Audio VAE decode|DiT core)\s+RAM (\d+) MiB, VRAM (\d+) MiB.*disk (\d+) MiB/gm
    )
  )
  if (!peak || !rows.length) return <pre>{text}</pre>
  const names: Record<string, string> = {
    'Text encoder': '文本编码',
    'DiT core': '视频采样',
    'Video VAE decode + media': '视频解码',
    'Audio VAE decode': '音频解码'
  }
  const amount = (n: string | number) => (Number(n) / 1024).toFixed(2)
  return (
    <div className="hEstimate">
      <div>
        {[
          ['内存峰值', peak[1]],
          ['显存峰值', peak[2]],
          ['临时磁盘', Math.max(...rows.map((x) => Number(x[4])))]
        ].map(([name, val]) => (
          <div key={name}>
            <span>{name}</span>
            <b>
              {amount(val)} <span>GiB</span>
            </b>
          </div>
        ))}
      </div>
      <table>
        <thead>
          <tr>
            <th>阶段</th>
            <th>内存</th>
            <th>显存</th>
            <th>磁盘</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((x, i) => (
            <tr key={i}>
              <td>{names[x[1]]}</td>
              {x.slice(2).map((v, k) => (
                <td key={k}>{amount(v)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <span>单位为 GiB，临时磁盘按单阶段最高值估算。请另留输出空间。</span>
      <details>
        <summary>查看引擎明细</summary>
        <pre>{text}</pre>
      </details>
    </div>
  )
}
export function Preview({ entry: e, owner }: { entry?: Entry; owner?: string }) {
  const [failed, setFailed] = useState(false)
  const [now, setNow] = useState(Date.now)
  const running = e && taskActive(e.status)
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running])
  const elapsed = Math.max(0, Math.floor((now - (e?.date ?? now)) / 1000))
  if (e?.video && !failed)
    return (
      <video
        src={'studio-video://output/' + (owner ? owner + '/' : '') + e.id}
        onError={() => setFailed(true)}
        controls
        autoPlay
        muted
        loop
        playsInline
      />
    )
  if (!e)
    return (
      <div className="hEmpty">
        <svg viewBox="0 0 260 110" aria-hidden="true">
          {Array.from({ length: 27 }, (_, i) => (
            <path
              key={i}
              d={`M ${3 + 1.2 * i} ${40 + i * 1.6} C 78 ${-40 + 5 * i}, 128 ${160 - 6 * i}, ${255 - i * 1.4} ${32 + i * 1.8}`}
              stroke="currentColor"
              strokeWidth="1.1"
              fill="none"
              opacity={0.35 + 0.6 * Math.sin((i * Math.PI) / 27)}
            />
          ))}
        </svg>
        <h2>视频预览</h2>
        <span>输入提示词，生成带立体声的本地视频</span>
      </div>
    )
  return (
    <>
      <div className="hReport" role="status">
        <b>
          {running && <LoaderCircle className="animate-spin" />}
          {failed
            ? '无法播放，请检查原视频位置或解码支持'
            : (e.h3?.estimate ? '内存预估' : '视频生成') + ' · ' + e.status}
          {running && ' · ' + Math.floor(elapsed / 60) + ':' + String(elapsed % 60).padStart(2, '0')}
        </b>
        {e.h3?.estimate && e.status === '已完成' ? <Estimate text={e.text} /> : <pre>{e.text}</pre>}
        {e.layers?.map((x) => (
          <pre key={x.name}>
            {x.name} · {x.text}
          </pre>
        ))}
        {running && !e.h3?.estimate && (
          <span>
            {e.h3?.settings.format === 'webm'
              ? '采样完成后，首批可解码的画面会在这里播放'
              : '无损视频将在封装完成后加载'}
          </span>
        )}
      </div>
      {running && !e.h3?.estimate && e.h3?.settings.format === 'webm' && <Live id={e.id} />}
    </>
  )
}
const refNames = { image: '图片', video: '视频', audio: '音频' } as const
const presets = [
  [256, 160],
  [512, 288],
  [832, 480],
  [1280, 736],
  [768, 768],
  [480, 832],
  [736, 1280]
]
export type VideoProps = {
  title: string
  sizes?: number[][]
  adapterLabel?: string
  fields: Request['fields']
  params?: ReactNode
  playset?: string
}
// Preserve valid, not-yet-submitted edits when switching to the blueprint editor.
let draft: H3Settings | undefined
export async function videoDefaults() {
  const lib = await perform<H3Library>('h3Library')
  if (!lib) return h3Defaults
  return draft ? { ...draft, models: draft.models || lib.settings.models } : lib.settings
}
export function VideoWorkspace({
  fields,
  params,
  playset,
  title,
  sizes = presets,
  adapterLabel
}: VideoProps) {
  const { s, session, appId } = useUI()
  const history = s.entries.filter((x) => x.session === session && x.h3)
  const [selected, select] = useState('')
  const e = history.find((x) => x.id === selected) ?? history[0]
  const [cfg, set] = useState(e?.h3?.settings ?? h3Defaults)
  const [assets, remember] = useState<Asset[]>([])
  const [ready, setReady] = useState<boolean>()
  const [prompt, setPrompt] = useState(e?.prompt ?? '')
  const [busy, wait] = useState(false)
  const [panel, show] = useState(true)
  const [manager, manage] = useState(false)
  const owner = s.apps.find((a) => a.current && a.meta.id === h3Id)?.workshopId
  async function returnToPanel() {
    manage(false)
    const lib = await perform<H3Library>('h3Library')
    if (lib) {
      remember(lib.assets)
      setReady(lib.ready)
      if (!cfg.models && lib.settings.models) patch({ models: lib.settings.models })
    }
  }
  const [brief, setBrief] = useState(false)
  useEffect(() => {
    void perform<H3Library>('h3Library').then((lib) => {
      setReady(!!lib?.ready)
      if (!lib) return
      remember(lib.assets)
      if (!e) set(draft ?? lib.settings)
    })
    const mq = matchMedia('(max-width: 990px)')
    const resize = () => {
      setBrief(mq.matches)
      show(!mq.matches)
    }
    resize()
    mq.addEventListener('change', resize)
    return () => mq.removeEventListener('change', resize)
  }, [])
  const patch = (v: Partial<H3Settings>) => {
    const next = { ...cfg, ...v }
    const parsed = h3Settings.safeParse(next)
    if (parsed.success) draft = parsed.data
    set(next)
  }
  const root = assets.find((a) => a.id === cfg.models)
  const frames = outputFrames(cfg),
    size = cfg.width + ' × ' + cfg.height
  async function submit(estimate = false) {
    if (busy || !ready) return
    if (!root) {
      show(true)
      return toast('请先选择权重目录', true)
    }
    if (!prompt.trim() && !playset) return toast('请输入提示词', true)
    const valid = h3Settings.safeParse(cfg)
    if (!valid.success) {
      show(true)
      return toast(
        '请检查输出参数 · ' +
          valid.error.issues[0].path.join('.') +
          '，宽高须为 32 的倍数，采样点为 0 或 2 至 1000',
        true
      )
    }
    wait(true)
    const id = await perform<string>('run', {
      session,
      app: appId,
      prompt,
      fields,
      input: '',
      output: '',
      shape: '',
      h3: { settings: cfg, estimate }
    })
    if (id) {
      select(id)
      if (brief) show(false)
    }
    wait(false)
  }
  return (
    <div className="hStudio">
      <Resources />
      {manager && owner && <ModelManager id={owner} name={title} close={() => void returnToPanel()} />}
      <div className="hBody">
        <section className="hStage">
          <div className="hRow hHead">
            <Clapperboard />
            <b>{playset || title}</b>
            <div className="grow" />
            {!!history.length && (
              <select aria-label="生成记录" value={e.id} onChange={(ev) => select(ev.target.value)}>
                {history.map((v, i) => (
                  <option key={v.id} value={v.id}>
                    #{history.length - i} {v.h3?.estimate ? '预估' : '视频'} · {v.status} ·{' '}
                    {formatDate(v.date)}
                  </option>
                ))}
              </select>
            )}
            <button
              className="icon"
              aria-label="生成参数"
              aria-expanded={panel}
              title="生成参数"
              onClick={() => show(!panel)}
            >
              <SlidersHorizontal />
            </button>
          </div>
          <div className="hViewer">
            <Preview key={e?.id} entry={e} />
          </div>
          <div className="hRow hControls">
            <small className="grow" title={e?.prompt}>
              {e
                ? e.video
                  ? e.h3!.settings.width +
                    ' × ' +
                    e.h3!.settings.height +
                    ' · ' +
                    outputFrames(e.h3!.settings) +
                    ' 帧 · 24 fps · ' +
                    e.h3!.settings.format.toUpperCase()
                  : e.prompt
                : size + ' · ' + frames + ' 帧 · 24 fps'}
            </small>
            {e && taskActive(e.status) && (
              <button className="btn compact" onClick={() => perform('cancel', e.id)}>
                <Square />
                取消
              </button>
            )}
            {e?.h3 && (
              <button
                className="icon"
                title="复用参数与提示词"
                onClick={() => {
                  draft = e.h3!.settings
                  set(e.h3!.settings)
                  setPrompt(e.prompt)
                }}
              >
                <RotateCcw />
              </button>
            )}
            {e?.video && (
              <>
                <button className="icon" title="打开视频位置" onClick={() => perform('h3Reveal', e.id)}>
                  <FolderOpen />
                </button>
                <button
                  className="icon"
                  title="另存视频"
                  onClick={() => perform('h3Save', e.id, '视频已保存')}
                >
                  <Download />
                </button>
              </>
            )}
            {e && (
              <button
                className="icon"
                title="删除会话"
                onClick={async () => {
                  await perform('removeSession', session)
                  if (!(await api.state()).sessions.some((x) => x.id === session)) start(appId)
                }}
              >
                <Trash2 />
              </button>
            )}
          </div>
          <div className="hCompose">
            <textarea
              value={prompt}
              aria-label="视频提示词"
              placeholder="描述主体、动作、镜头和声音…"
              maxLength={8000}
              onChange={(ev) => setPrompt(ev.target.value)}
              onKeyDown={(ev) => {
                if (ev.ctrlKey && ev.key === 'Enter') {
                  ev.preventDefault()
                  void submit()
                }
              }}
            />
            <div className="hRow">
              <small className="grow">
                {ready === false
                  ? '未找到项目引擎'
                  : cfg.mode.toUpperCase() + ' · ' + (frames / 24).toFixed(2) + ' 秒'}
              </small>
              <button className="btn compact" disabled={!ready || busy} onClick={() => submit(true)}>
                预估内存
              </button>
              <button
                className="primary compact"
                disabled={!ready || busy}
                title="Ctrl + Enter"
                onClick={() => submit()}
              >
                <Play />
                生成视频
              </button>
            </div>
          </div>
        </section>

        {panel && (
          <aside className="hPanel">
            <div className="hRow">
              <h3 className="grow">生成参数</h3>
              {owner && (
                <button className="btn compact" onClick={() => manage(true)}>
                  模型管理
                </button>
              )}
              <button className="icon" title="收起参数" onClick={() => show(false)}>
                <PanelRightClose />
              </button>
            </div>
            <VideoControls
              cfg={cfg}
              patch={patch}
              assets={assets}
              remember={remember}
              sizes={sizes}
              adapterLabel={adapterLabel}
              params={params}
              playset={playset}
            />
          </aside>
        )}
      </div>
    </div>
  )
}

type Controls = {
  cfg: H3Settings
  patch: (v: Partial<H3Settings>) => void
  assets: Asset[]
  remember: React.Dispatch<React.SetStateAction<Asset[]>>
  sizes?: number[][]
  adapterLabel?: string
  playset?: string
  params?: ReactNode
  node?: { id?: string; changeFolder: (id?: string) => void; wired: H3Settings['refs'] }
}
// Both surfaces use the same controls. Only their storage and output selection differ.
export function VideoControls({
  cfg,
  patch,
  assets,
  remember,
  sizes = presets,
  adapterLabel,
  playset,
  params,
  node
}: Controls) {
  const { s } = useUI()
  const [folder, setFolder] = useState<{ id: string; path: string }>()
  useEffect(() => {
    if (!node?.id) return
    let active = true
    void perform<{ id: string; path: string }>('blueprintFolder', { id: node.id }).then((v) => {
      if (active) setFolder(v)
    })
    return () => {
      active = false
    }
  }, [node?.id])
  async function chooseFolder() {
    const v = await perform<{ id: string; path: string } | false>('blueprintFolder', 'choose')
    if (v) {
      setFolder(v)
      node?.changeFolder(v.id)
    }
  }
  const destinationPath = node?.id ? (node.id === folder?.id ? folder.path : '读取中…') : s.h3OutputDir
  const effective = node
    ? [...cfg.refs.filter((r) => !node.wired.some((w) => w.kind === r.kind)), ...node.wired]
    : cfg.refs
  const asset = (id: string) => assets.find((a) => a.id === id)
  const frames = outputFrames({ ...cfg, refs: effective })
  const root = asset(cfg.models)
  const output = destinationPath ?? s.root + '\\outputs'
  const base = root?.path.split(/[\\/]/).slice(0, -1).join('/').toLowerCase()
  const adapters = [2, 4].map((steps) => ({
    steps,
    file: assets.find(
      (a) =>
        a.kind === 'lora' &&
        a.path.replaceAll('\\', '/').toLowerCase() ===
          base + '/adapters/pi_h3_' + steps + 'step_adapter/diffusion_pytorch_model.safetensors'
    )
  }))
  function chooseAdapter(file: Asset) {
    const others = cfg.loras.filter((l) => !adapters.some((a) => a.file?.id === l.id))
    patch({ steps: 0, loras: [...others, { id: file.id, scale: 1, enabled: true }] })
  }
  const size = cfg.width + ' × ' + cfg.height
  async function add(kind: FileType) {
    const files = await perform<Asset[]>('h3Pick', kind)
    if (!files?.length) return
    remember((old) => [...old.filter((a) => !files.some((f) => f.id === a.id)), ...files])
    if (kind === 'models') {
      patch({ models: files[0].id })
      const lib = await perform<H3Library>('h3Library')
      if (lib) remember(lib.assets)
    } else if (kind === 'lora')
      patch({
        loras: [
          ...cfg.loras,
          ...files
            .filter((f) => !cfg.loras.some((l) => l.id === f.id))
            .map((f) => ({ id: f.id, enabled: true, scale: 1 }))
        ]
      })
    else patch({ refs: [...cfg.refs, ...files.map((f) => ({ id: f.id, kind }))] })
  }
  function number(
    key: 'width' | 'height' | 'steps' | 'frames' | 'ram' | 'vram' | 'kv' | 'gpu' | 'imageEdge' | 'videoEdge',
    label: string,
    min = 0,
    max = 1048576,
    step = 1
  ) {
    return (
      <label>
        {label}
        <input
          type="number"
          min={min}
          max={max}
          step={step}
          value={cfg[key]}
          onChange={(ev) => patch({ [key]: Number(ev.target.value) })}
        />
      </label>
    )
  }
  return (
    <div className="form">
      <label>
        权重目录
        <button className="hFolder" title={root?.path || '请选择模型目录'} onClick={() => add('models')}>
          <FolderOpen />
          <span>{root ? root.path.split(/[\\/]/).slice(-3).join(' / ') : '选择权重目录'}</span>
        </button>
      </label>
      <div className="hDestination">
        <div className="hRow">
          <span className="grow">输出文件夹</span>
          {(node ? node.id : destinationPath) && (
            <button
              onClick={() =>
                node ? node.changeFolder(undefined) : perform('h3Output', 'reset', '已恢复默认输出文件夹')
              }
              title="恢复默认输出文件夹"
            >
              {node ? '跟随工作区' : '恢复默认'}
            </button>
          )}
          <button
            onClick={() =>
              node?.id ? perform('blueprintFolder', { id: node.id, open: true }) : perform('h3Output', 'open')
            }
            title="打开输出文件夹"
          >
            打开
          </button>
        </div>
        <button
          className="hFolder"
          aria-label="选择输出文件夹"
          title={output}
          onClick={() =>
            node ? chooseFolder() : perform('h3Output', 'choose', '已更新输出文件夹，仅对新任务生效')
          }
        >
          <FolderOpen />
          <span>
            {destinationPath
              ? output.split(/[\\/]/).slice(-2).join(' / ') || output
              : '默认 · library / outputs'}
          </span>
          <span className="hChange">更改</span>
        </button>
      </div>
      <label>
        生成方式
        <select
          value={cfg.mode}
          onChange={(ev) => patch(switchMode(cfg, ev.target.value as H3Settings['mode']))}
        >
          <option value="t2va">文生视频</option>
          <option value="fl2va">图生视频 · 关键帧</option>
          <option value="ref2va">多模态参考</option>
        </select>
      </label>
      {cfg.mode !== 't2va' && (
        <>
          <div className="hRow">
            {(['image', 'video', 'audio'] as const).map((kind) =>
              cfg.mode === 'fl2va' && kind === 'video' ? null : (
                <button
                  className="btn compact"
                  key={kind}
                  disabled={node?.wired.some((w) => w.kind === kind)}
                  onClick={() => add(kind)}
                >
                  <Plus />
                  {refNames[kind]}
                </button>
              )
            )}
          </div>
          {node?.wired.length ? <small>连线素材优先于同类手选素材，可在「输入」调整顺序。</small> : null}
          {cfg.refs.map((r, i) => (
            <div className="hRow" key={i}>
              <small>
                {i + 1} · {refNames[r.kind]}
                {node?.wired.some((w) => w.kind === r.kind) ? '（连线替代）' : ''}
              </small>
              <span className="grow" title={asset(r.id)?.path}>
                {asset(r.id)?.name}
              </span>
              <button
                className="icon"
                title="移除素材"
                onClick={() => patch({ refs: cfg.refs.filter((_, j) => j !== i) })}
              >
                <X />
              </button>
            </div>
          ))}
          {cfg.mode === 'fl2va' ? (
            effective.filter((r) => r.kind === 'image').length === 1 ? (
              <label className="hCheck">
                <input
                  type="checkbox"
                  checked={cfg.lastOnly}
                  onChange={(ev) => patch({ lastOnly: ev.target.checked })}
                />
                用作尾帧
              </label>
            ) : (
              <small>依次添加关键帧，可搭配一段音频</small>
            )
          ) : (
            <div className="hPair">
              {number('imageEdge', '参考图短边', 32, 4096)}
              {number('videoEdge', '参考视频短边', 32, 768)}
            </div>
          )}
        </>
      )}
      <div className="hSection">
        <div className="hRow">
          <b className="grow">外部 LoRA</b>
          <button className="btn compact" onClick={() => add('lora')}>
            <Plus />
            添加 LoRA
          </button>
        </div>
        {cfg.mode !== 'ref2va' && adapters.some((a) => a.file) && (
          <div className="hQuick">
            {adapters.map(
              ({ steps, file }) =>
                file && (
                  <button
                    key={file.id}
                    aria-pressed={cfg.loras.some((l) => l.id === file.id && l.enabled)}
                    title={'使用本地适配器并自动设定采样点 · ' + file.path}
                    onClick={() => chooseAdapter(file)}
                  >
                    {adapterLabel || 'LoRA'} · {steps} 步
                  </button>
                )
            )}
          </div>
        )}
        {cfg.loras.map((l, i) => {
          const a = asset(l.id)
          const edit = (v: Partial<typeof l>) =>
            patch({ loras: cfg.loras.map((old, j) => (i === j ? { ...old, ...v } : old)) })
          return (
            <div className="hRow hLora" key={l.id}>
              <input
                type="checkbox"
                aria-label="启用 LoRA"
                checked={l.enabled}
                onChange={(ev) => edit({ enabled: ev.target.checked })}
              />
              <span className="grow" title={a?.path}>
                {a?.name === 'diffusion_pytorch_model.safetensors' ? a.path.split(/[\\/]/).at(-2) : a?.name}
              </span>
              <input
                type="number"
                aria-label="LoRA 强度"
                disabled={!l.enabled}
                min={-100}
                max={100}
                step={0.05}
                value={l.scale}
                onChange={(ev) => edit({ scale: Number(ev.target.value) })}
              />
              <button
                className="icon"
                title="移除 LoRA"
                onClick={() => patch({ loras: cfg.loras.filter((x) => x.id !== l.id) })}
              >
                <X />
              </button>
            </div>
          )
        })}
        <small>
          {cfg.loras.some((l) => adapters.some((a) => a.file?.id === l.id))
            ? (adapterLabel || 'LoRA') + ' 请保持强度 1、采样点自动'
            : '支持叠加多个 .safetensors 文件'}
        </small>
      </div>
      <div className="hRow">
        <b className="grow">视频输出</b>
        <select
          aria-label="尺寸预设"
          value={size}
          onChange={(ev) => {
            const [width, height] = ev.target.value.split(' × ').map(Number)
            patch({ width, height })
          }}
        >
          {sizes.map((p) => (
            <option key={p.join()}>{p.join(' × ')}</option>
          ))}
          {!sizes.some((p) => p.join(' × ') === size) && <option>{size}</option>}
        </select>
      </div>
      <div className="hPair">
        {number('width', '宽度', 32, 4096, 32)}
        {number('height', '高度', 32, 4096, 32)}
        {number('frames', cfg.mode === 'fl2va' ? '每段帧数' : '帧数', 1, 345)}
        <label>
          格式
          <select
            value={cfg.format}
            onChange={(ev) => patch({ format: ev.target.value as H3Settings['format'] })}
          >
            <option value="webm">WebM</option>
            <option value="mkv">MKV 无损</option>
          </select>
        </label>
      </div>
      <small>
        对齐后 {frames} 帧 · 24 fps · {(frames / 24).toFixed(2)} 秒
      </small>
      <div className="hPair">
        {number('steps', '采样点 · 0 自动', 0, 1000)}
        <label>
          种子
          <div className="hRow">
            <input inputMode="numeric" value={cfg.seed} onChange={(ev) => patch({ seed: ev.target.value })} />
            <button
              className="icon"
              title="随机种子"
              onClick={() => patch({ seed: String(crypto.getRandomValues(new Uint32Array(1))[0]) })}
            >
              <Shuffle />
            </button>
          </div>
        </label>
      </div>
      <details>
        <summary>设备与内存预算</summary>
        <div className="form">
          <div className="hPair">
            {number('gpu', 'GPU · -1 自动', -1, 63)}
            {number('kv', 'KV 缓存 MiB', 1)}
            {number('ram', '内存 MiB')}
            {number('vram', '显存 MiB')}
          </div>
          <small>内存和显存填 0 自动分配，预算不足会占用临时磁盘空间。请先预估内存。</small>
          <label>
            近似计算
            <select value={cfg.rough} onChange={(ev) => patch({ rough: Number(ev.target.value) })}>
              {['精确计算', '交替文本', '交替全量', '冻结全量'].map((name, i) => (
                <option value={i} key={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </details>
      {playset && (
        <>
          <button className="btn compact" onClick={() => go('播放集')}>
            管理播放集 · 第一位优先
          </button>
          {params}
        </>
      )}
    </div>
  )
}
