import { useState, useRef, useEffect, useMemo } from 'react'
import {
  Paperclip,
  ArrowUp,
  ChevronDown,
  Boxes,
  SlidersHorizontal,
  Plus,
  X,
  Copy,
  Download,
  Trash2,
  PackageOpen,
  ArrowRight,
  FileBox,
  LoaderCircle,
  Square,
  AppWindow
} from 'lucide-react'
import {
  useUI,
  Modal,
  perform,
  menu,
  go,
  importModel,
  start,
  openApp,
  toast,
  Photo,
  formatDate,
  problem,
  mode,
  popup
} from './ui'
import { H3Workspace } from './project-ui'
import { component, controlDefault } from '../../protocol/blueprint'
import { h3Id } from '../../protocol/h3'
import { resolveSet, playsetTarget } from '../../protocol/playsets'
import { manifest, taskActive, type Entry, type Manifest, type Request } from '../../protocol'

// A raster of projected samples, using the same neutral values as the NCNN icon.
const wave = Array.from({ length: 19 }, (_, row) => {
  const z = row / 18
  const points = Array.from({ length: 85 }, (_, col) => {
    const x = col / 84
    const v = Math.sin(x * Math.PI)
    const peak = (a: number, b: number) => Math.exp(-Math.pow((x - a) / b, 2))
    const y =
      63 +
      z * 47 -
      68 * peak(0.34 + 0.14 * z, 0.14) +
      24 * peak(0.5 + 0.05 * z, 0.15) -
      55 * peak(0.72 - 0.12 * z, 0.13)
    const w = 1 + 2.2 * v * (0.46 + z * 0.54)
    return `M${(x * 458 + 10 + z * (0.5 - x) * 44).toFixed(1)} ${(y + 6 * v * Math.cos(7 * x + 3 * z)).toFixed(1)}h${w.toFixed(1)}v${w.toFixed(1)}h-${w.toFixed(1)}Z`
  })
  return <path key={row} d={points.join('')} opacity={0.21 + 0.77 * z} />
})
function Weave() {
  return (
    <svg className="weave" viewBox="0 -15 480 155" fill="url(#ink)" aria-hidden="true">
      <defs>
        <linearGradient id="ink">
          <stop stopColor="currentColor" stopOpacity="0" />
          <stop offset=".24" stopColor="currentColor" />
          <stop offset=".76" stopColor="currentColor" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      {wave}
    </svg>
  )
}

function Message({ e }: { e: Entry }) {
  return (
    <article>
      <div className="sent">
        {e.source && <Photo entry={e} file={e.source} />} {e.prompt}
      </div>
      <section className="reply">
        <span className="tile">
          <Boxes />
        </span>
        <div className="grow">
          <div className="flex items-center gap-3">
            <strong>{e.app}</strong>
            <small>{formatDate(e.date)}</small>
            {taskActive(e.status) ? (
              <button className="btn compact" onClick={() => perform('cancel', e.id)}>
                <Square />
                {e.status} · 取消
              </button>
            ) : (
              <span className={e.status === '失败' ? 'danger' : 'muted'}>{e.status}</span>
            )}
          </div>
          {e.image && <Photo file={e.image} entry={e} />}
          <div className="textout">{e.text}</div>
          {e.layers?.map((x) => (
            <details key={x.name}>
              <summary>{x.name} · 联动结果</summary>
              <div className="textout">{x.text}</div>
            </details>
          ))}
          <div className="actions">
            <small>{e.info}</small>
            {e.text && (
              <button
                className="icon"
                title="复制结果"
                onClick={() =>
                  navigator.clipboard
                    .writeText(e.text)
                    .then(() => toast('已复制'))
                    .catch(problem)
                }
              >
                <Copy />
              </button>
            )}
            {e.image && (
              <button className="icon" title="保存图片" onClick={() => perform('savePhoto', e.image)}>
                <Download />
              </button>
            )}
          </div>
        </div>
      </section>
    </article>
  )
}
function Fields({
  meta,
  values,
  set
}: {
  meta: Manifest
  values: Request['fields']
  set: (v: Request['fields']) => void
}) {
  return (
    <div className="form">
      {component(meta).controls.map((f) => {
        const v = values[f.key]
        const change = (value: string | number | boolean) => set({ ...values, [f.key]: value })
        return (
          <label key={f.key} title={f.description}>
            {f.label}
            {f.type === 'select' ? (
              <select value={String(v)} onChange={(e) => change(e.target.value)}>
                {f.options?.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            ) : f.type === 'checkbox' ? (
              <input type="checkbox" checked={Boolean(v)} onChange={(e) => change(e.target.checked)} />
            ) : (
              <div className="actions">
                <input
                  type={f.type === 'slider' ? 'range' : f.type}
                  min={f.min}
                  max={f.max}
                  step={f.step}
                  value={String(v)}
                  onChange={(e) => change(f.type === 'text' ? e.target.value : Number(e.target.value))}
                />
                {f.type === 'slider' && v}
              </div>
            )}
          </label>
        )
      })}
    </div>
  )
}
export default function Workspace() {
  const { s, session, appId, draft, menu: dialog } = useUI()
  const ext = s.apps.find((a) => a.meta.id === appId && a.current && a.enabled)
  const loaded = !!appId && appId === playsetTarget(s.loadedSet)
  const set = loaded ? s.loadedSet : s.playsets.find((p) => '@' + p.id === appId)
  const inactive = !!set && !loaded
  const plan = set && resolveSet(set, s.apps, s.models)
  const meta = draft ? manifest.parse(JSON.parse(draft.manifest)) : plan?.mods.length ? plan.meta : ext?.meta
  const model = s.models.find((m) => m.id === (plan?.slots.default || s.settings.model))
  const [prompt, setPrompt] = useState(''),
    [image, setImage] = useState<string>()
  const [audio, setAudio] = useState<Float32Array>(),
    [clip, setClip] = useState('')
  const video = useRef<HTMLVideoElement>(null)
  const [shape, setShape] = useState(''),
    [input, setInput] = useState(''),
    [output, setOutput] = useState('')
  const [fields, setFields] = useState<Request['fields']>({})
  const picker = useRef<HTMLInputElement>(null),
    end = useRef<HTMLDivElement>(null)
  const [sending, setSending] = useState(false)
  const [loadingSet, setLoadingSet] = useState(false)
  const rows = useMemo(() => s.entries.filter((e) => e.session === session).reverse(), [s.entries, session])
  const apps = s.apps.filter((a) => a.enabled && a.current)
  const full = meta?.mode === 'workspace'
  const acceptsImage = !meta || meta.permissions.includes('image')
  const acceptsAudio = !meta || meta.permissions.includes('audio')
  useEffect(
    () => () => {
      if (clip) URL.revokeObjectURL(clip)
    },
    [clip]
  )
  const usesModel = !meta || meta.permissions.includes('inference')
  const missing = inactive || (!!appId && !meta && !plan) || !!plan?.issues.length
  const title = set?.name || meta?.name || model?.name || '开始一次本地推理'
  useEffect(() => {
    setInput(model?.inputs[0] || '')
    setOutput(model?.outputs[0] || '')
    setShape('')
  }, [model?.id])
  useEffect(() => {
    const controls = meta ? component(meta).controls : []
    setFields(Object.fromEntries(controls.map((f) => [f.key, controlDefault(f)])))
  }, [meta?.id, meta?.version, plan?.order.join(','), plan?.mods.map((m) => m.hash).join(',')])
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [rows.length, rows.at(-1)?.status])
  async function file(f?: File) {
    if (!f) return
    try {
      if (f.type.startsWith('audio/') && acceptsAudio) {
        if (f.size > 32 << 20) throw Error('音频文件最大 32 MiB')
        const context = new OfflineAudioContext(1, 1, 16000)
        const buffer = await context.decodeAudioData(await f.arrayBuffer())
        if (buffer.duration > 300) throw Error('音频片段最长 5 分钟')
        const mono = new Float32Array(buffer.length)
        for (let c = 0; c < buffer.numberOfChannels; c++) {
          const src = buffer.getChannelData(c)
          for (let j = 0; j < mono.length; j++) mono[j] += src[j] / buffer.numberOfChannels
        }
        setAudio(mono)
        setImage(undefined)
        setClip('')
        return
      }
      if (!acceptsImage) throw Error('应用未获得图片权限')
      if (f.type.startsWith('video/')) {
        setClip(URL.createObjectURL(f))
        setAudio(undefined)
        setImage(undefined)
        return
      }
      if (f.size > 16 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(f.type))
        throw Error('请添加 16 MiB 以内的 PNG、JPG 或 WebP 图片')
      const reader = new FileReader()
      reader.onload = () => {
        setAudio(undefined)
        setClip('')
        setImage(String(reader.result))
      }
      reader.readAsDataURL(f)
    } catch (e) {
      problem(e)
    }
  }
  async function submit() {
    if (sending || missing) return
    if (!model && !meta) return menu('model')
    if (!prompt.trim() && !image && !audio && !clip && !meta) return toast('输入张量数据或添加图片')
    let frame = image
    if (clip) {
      const v = video.current
      if (!v || v.readyState < 2 || v.seeking) return toast('等待视频帧就绪', true)
      v.pause()
      const c = document.createElement('canvas')
      c.width = v.videoWidth
      c.height = v.videoHeight
      c.getContext('2d')!.drawImage(v, 0, 0)
      frame = c.toDataURL('image/png')
    }
    setSending(true)
    const id = await perform('run', {
      session,
      app: appId,
      prompt,
      image: frame,
      audio,
      fields,
      input,
      output,
      shape,
      draft
    })
    if (id) {
      setPrompt('')
      setImage(undefined)
      setAudio(undefined)
    }
    setSending(false)
  }
  const params = meta ? (
    <Fields meta={meta} values={fields} set={setFields} />
  ) : (
    <div className="form">
      <label>
        输入节点
        <input placeholder="第一个输入" value={input} onChange={(e) => setInput(e.target.value)} />
      </label>
      <label>
        输出节点
        <input placeholder="第一个输出" value={output} onChange={(e) => setOutput(e.target.value)} />
      </label>
      <label>
        张量形状
        <input
          placeholder="宽 × 高 × 通道，可留空"
          value={shape}
          onChange={(e) => setShape(e.target.value)}
        />
      </label>
      <p>
        数值默认按一维 FP32 张量传入。图片默认使用原尺寸 RGB，按通道排列并除以 255。指定宽、高、1 可转灰度。
      </p>
    </div>
  )
  if (!draft && !missing && (ext?.meta.id === h3Id || plan?.mods.some((x) => x.meta.id === h3Id)))
    return <H3Workspace fields={fields} params={params} playset={set?.name} />
  return (
    <div
      className={'workspace ' + (full ? 'full' : '')}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        void file(e.dataTransfer.files[0])
      }}
    >
      {full && (
        <aside className="inspector">
          <h2>{meta.name}</h2>
          {plan ? (
            <div className="modSummary">
              <p>{inactive ? '未加载' : '已加载'} · 第一位优先</p>
              {plan.order.map((n, i) => (
                <div key={n}>
                  <small>{i + 1}</small>{' '}
                  {plan.mods.find((a) => a.workshopId === n)?.meta.name ||
                    s.models.find((m) => m.workshopId === n)?.name}
                </div>
              ))}
              <button className="btn compact" onClick={() => go('播放集')}>
                管理播放集
              </button>
            </div>
          ) : (
            <p>{meta.description}</p>
          )}
          {params}
        </aside>
      )}
      <div className="conversation">
        {(rows.length > 0 || draft) && (
          <div className="sessionbar">
            {draft ? (
              <button className="btn compact" onClick={() => go('开发者中心')}>
                返回编辑器
              </button>
            ) : (
              <b>{s.sessions.find((x) => x.id === session)?.title}</b>
            )}
            <div className="actions">
              <button className="icon" title="导出会话" onClick={() => perform('exportSession', session)}>
                <Download />
              </button>
              <button
                className="icon"
                title="删除会话"
                onClick={async () => {
                  await perform('removeSession', session)
                  if (!(await window.studio.state()).sessions.some((x) => x.id === session))
                    start(popup || (missing ? '' : appId))
                }}
              >
                <Trash2 />
              </button>
            </div>
          </div>
        )}
        <div className={'feed ' + (!rows.length ? 'centered' : '')}>
          {!rows.length ? (
            <div className="hero">
              <Weave />
              <h1>{inactive ? title : missing ? (plan ? '播放集需要修复' : '应用已停用') : title}</h1>
              <p>
                {missing
                  ? plan?.issues.join(' · ') ||
                    (inactive ? '加载此播放集后可以继续会话' : '请在我的应用中重新启用')
                  : meta
                    ? meta.description || '输入内容，运行本地应用'
                    : model
                      ? '输入数值或图片，开始在本机运行模型'
                      : '导入 NCNN 模型，或打开一个本地应用'}
              </p>
              {!meta && !popup && !model && (
                <div className="quick">
                  <button onClick={importModel}>
                    <FileBox />
                    导入模型
                    <ArrowRight />
                  </button>
                  <button onClick={() => go('创意工坊')}>
                    <PackageOpen />
                    浏览工坊
                    <ArrowRight />
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="thread">
              {rows.map((e) => (
                <Message key={e.id} e={e} />
              ))}
              <div ref={end} />
            </div>
          )}
        </div>
        <footer>
          {inactive && (
            <div className="line wrap">
              <span className="grow truncate" title={set.name}>
                「{set.name}」尚未加载
              </span>
              <button
                className="btn compact"
                disabled={loadingSet}
                onClick={async () => {
                  setLoadingSet(true)
                  try {
                    const target = await perform<string>('loadSet', set.id)
                    if (target === '') start()
                  } finally {
                    setLoadingSet(false)
                  }
                }}
              >
                {loadingSet ? '正在加载' : '加载该播放集'}
              </button>
            </div>
          )}
          <div className="composer">
            {clip && (
              <div className="line">
                <video
                  style={{ maxHeight: 125, maxWidth: '65%' }}
                  ref={video}
                  src={clip}
                  controls
                  muted
                  onError={() => {
                    setClip('')
                    toast('无法解码该视频格式', true)
                  }}
                />
                <small>推理当前帧</small>
                <button className="icon" title="移除视频" onClick={() => setClip('')}>
                  <X />
                </button>
              </div>
            )}
            {audio && (
              <div className="line">
                <small>单声道 · 16 kHz · {(audio.length / 16000).toFixed(2)} 秒</small>
                <button className="icon" title="移除音频" onClick={() => setAudio(undefined)}>
                  <X />
                </button>
              </div>
            )}
            {image && (
              <div className="attachment">
                <img src={image} />
                <button title="移除图片" onClick={() => setImage(undefined)}>
                  <X />
                </button>
              </div>
            )}
            <textarea
              disabled={inactive}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') void submit()
              }}
              onPaste={(e) => {
                if (e.clipboardData.files.length) void file(e.clipboardData.files[0])
              }}
              placeholder={meta?.placeholder || (meta ? '输入内容…' : '输入张量数值，或拖入一张图片…')}
            />
            <div className="tools">
              {(acceptsImage || acceptsAudio) && (
                <>
                  <button
                    className="icon"
                    title="添加图片、视频帧或音频"
                    onClick={() => picker.current?.click()}
                  >
                    <Paperclip />
                  </button>
                  <input
                    hidden
                    type="file"
                    accept={[
                      acceptsImage ? 'image/png,image/jpeg,image/webp,video/mp4,video/webm' : '',
                      acceptsAudio ? 'audio/*' : ''
                    ]
                      .filter(Boolean)
                      .join(',')}
                    ref={picker}
                    onChange={(e) => {
                      void file(e.target.files?.[0])
                      e.target.value = ''
                    }}
                  />
                </>
              )}
              {!popup && !draft && (
                <button className="pill" onClick={() => menu('app')}>
                  <AppWindow />
                  <span>{set?.name || meta?.name || '直接推理'}</span>
                  <ChevronDown />
                </button>
              )}
              {usesModel && !plan?.slots.default && (
                <button className="pill" onClick={() => menu('model')}>
                  <Boxes />
                  <span>{model?.name || '选择模型'}</span>
                  <ChevronDown />
                </button>
              )}
              {!full && (!meta || component(meta).controls.length > 0) && (
                <button className="icon" onClick={() => menu('params')} title="参数设置">
                  <SlidersHorizontal />
                </button>
              )}
              <button
                className="run"
                title="运行 (Ctrl + Enter)"
                disabled={sending || missing}
                onClick={submit}
              >
                {sending ? <LoaderCircle className="spin" /> : <ArrowUp />}
              </button>
            </div>
          </div>
          <div className="footnote">
            <span>仅在本机处理</span>
            <span>Ctrl + Enter 运行</span>
          </div>
        </footer>
      </div>
      {dialog === 'params' && (
        <Modal title="运行参数" close={() => menu('')}>
          {params}
          <button className="primary" onClick={() => menu('')}>
            完成
          </button>
        </Modal>
      )}
      {dialog === 'app' && (
        <Modal title="切换应用 · 新会话" close={() => menu('')}>
          <button className="choice" onClick={() => start()}>
            <Boxes />
            直接推理<small>原始张量 / 图片</small>
          </button>
          {apps.map((a) => (
            <button
              className="choice"
              key={a.hash}
              onClick={() => {
                menu('')
                openApp(a)
              }}
            >
              <AppWindow />
              {a.meta.name}
              <small>{mode[a.meta.mode]}</small>
            </button>
          ))}
          <button className="btn" onClick={() => go('创意工坊')}>
            <Plus />
            添加应用
          </button>
        </Modal>
      )}
    </div>
  )
}
