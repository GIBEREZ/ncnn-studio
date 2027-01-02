import { useEffect, useState, type ReactNode } from 'react'
import { create } from 'zustand'
import * as Dialog from '@radix-ui/react-dialog'
import { X, ChevronDown, Search, Check, Box, type LucideIcon } from 'lucide-react'
import {
  backends,
  precisions,
  type API,
  type Settings,
  type State,
  type Project,
  type Extension,
  type Entry
} from '../../protocol'
import { playsetTarget } from '../../protocol/playsets'

declare global {
  interface Window {
    studio: API
  }
}
export const api = window.studio
export const pages = [
  '工作台',
  '创意工坊',
  '我的应用',
  '模型库',
  '任务中心',
  '推理环境',
  '开发者中心',
  '设置',
  '播放集',
  'Agent 集成'
] as const
export type Page = (typeof pages)[number]
export const popup = new URLSearchParams(location.hash.slice(1)).get('app')
type Location = { page: Page; session: string; appId: string; draft?: Project }
type UI = {
  past: Location[]
  future: Location[]
  s: State
  page: Page
  session: string
  appId: string
  draft?: Project
  toast: string
  error: boolean
  menu: string
  fold: boolean
  log: string
  loading: string
}
export const useUI = create<UI>(() => ({
  past: [],
  future: [],
  s: null as unknown as State,
  page: '工作台',
  session: crypto.randomUUID(),
  appId: popup || '',
  menu: '',
  toast: '',
  error: false,
  fold: false,
  log: '',
  loading: ''
}))
export const update = useUI.setState
function current({ page, session, appId, draft }: UI): Location {
  return { page, session, appId, draft }
}
function navigate(next: Location) {
  const ui = useUI.getState()
  if (ui.page === next.page && ui.session === next.session && ui.appId === next.appId) return
  update({ ...next, past: [...ui.past.slice(-39), current(ui)], future: [], menu: '' })
}
export function travel(direction: 'past' | 'future') {
  const ui = useUI.getState()
  const next = ui[direction].at(-1)
  if (!next) return
  const other = direction === 'past' ? 'future' : 'past'
  update({ ...next, menu: '', [direction]: ui[direction].slice(0, -1), [other]: [...ui[other], current(ui)] })
}
export function go(page: Page) {
  const ui = useUI.getState()
  if (page === '工作台' && !popup) {
    const target = playsetTarget(ui.s.loadedSet)
    if (ui.appId !== target || ui.draft) return start(target)
  }
  navigate({ ...current(ui), page })
}
export function start(appId = '', session: string = crypto.randomUUID(), draft?: Project) {
  navigate({ appId, session, draft, page: '工作台' })
}
export async function newSession(target?: string) {
  const { s, page, appId } = useUI.getState()
  if (popup) return start(popup)
  if (!s) return start()
  const loaded = playsetTarget(s.loadedSet)
  const id = target ?? (page === '工作台' && !appId.startsWith('@') ? appId : loaded)
  if (!id || id === loaded) return start(id)
  if (id.startsWith('@')) {
    const launched = await perform<string>('launchSet', id.slice(1))
    if (launched !== undefined) {
      await refresh()
      start(launched)
    }
    return
  }
  const app = s.apps.find((a) => a.current && a.enabled && a.meta.id === id)
  if (app) openApp(app)
  else start()
}
export async function refresh() {
  const s = await api.state()
  const first = !useUI.getState().s && !popup
  if (first) update({ s, appId: playsetTarget(s.loadedSet) })
  else update({ s })
  if (first && s.playsetWarning) toast(s.playsetWarning, true)
}
let timer: number
export function toast(msg: string, error = false) {
  update({ toast: msg, error })
  clearTimeout(timer)
  timer = window.setTimeout(() => update({ toast: '' }), error ? 8200 : 3200)
}
export function problem(err: unknown) {
  toast(
    String(err)
      .replace(/^.*?Error invoking remote method 'studio': /, '')
      .replace(/^Error: /, '')
      .slice(0, 700),
    true
  )
}
export async function perform<T = unknown>(
  op: string,
  p?: unknown,
  success?: string
): Promise<T | undefined> {
  try {
    const r = await api.perform(op, p)
    if (success && r !== false) toast(success)
    return r as T
  } catch (e) {
    problem(e)
  }
}
export async function configure(fields: Partial<Settings>) {
  const opts = { ...useUI.getState().s.settings, ...fields }
  await perform('settings', opts)
  await refresh()
}
export function openApp(a: Extension) {
  if (a.meta.mode === 'window' && !popup) void perform('launch', a.hash)
  else start(a.meta.id)
}
export async function importModel() {
  update({ loading: '正在校验模型文件' })
  try {
    if (await perform('importModel')) {
      await refresh()
      toast('模型已导入并选中')
      update({ menu: '' })
    }
  } finally {
    update({ loading: '' })
  }
}
export function Modal({
  title,
  children,
  close,
  wide = false
}: {
  title: string
  children: ReactNode
  close: () => void
  wide?: boolean
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(v) => {
        if (!v) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content aria-describedby={undefined} className={'modal ' + (wide ? 'wide' : '')}>
          <header>
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close className="icon" title="关闭">
              <X />
            </Dialog.Close>
          </header>
          <div className="modal-body">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
export function Title({ title, sub, children }: { title: string; sub: string; children?: ReactNode }) {
  return (
    <section className="title">
      <div>
        <h1>{title}</h1>
        <p>{sub}</p>
      </div>
      <div className="actions">{children}</div>
    </section>
  )
}
export function Empty({
  icon: Icon,
  title,
  sub,
  children
}: {
  icon: LucideIcon
  title: string
  sub: string
  children?: ReactNode
}) {
  return (
    <div className="empty">
      <span className="tile large">
        <Icon />
      </span>
      <h2>{title}</h2>
      <p>{sub}</p>
      {children}
    </div>
  )
}
export function Filter({
  value,
  change,
  placeholder
}: {
  value: string
  change: (q: string) => void
  placeholder: string
}) {
  return (
    <label className="filter">
      <Search />
      <input value={value} onChange={(e) => change(e.target.value)} placeholder={placeholder} />
    </label>
  )
}
export const size = (b: number) =>
  b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(1) + ' MB'
export const formatDate = (when: number) =>
  new Date(when).toLocaleString('zh-CN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
export const mode = { window: '独立小窗', workspace: '工作区', chat: '会话' }
export const menu = (menu: string) => update({ menu })
export function Pick({
  value,
  labels,
  change,
  disabled = []
}: {
  value: number
  labels: string[]
  change: (i: number) => void
  disabled?: number[]
}) {
  return (
    <label className="pick">
      <select value={value} onChange={(e) => change(Number(e.target.value))}>
        {labels.map((v, i) => (
          <option key={i} value={i} disabled={disabled.includes(i)}>
            {v}
          </option>
        ))}
      </select>
      <ChevronDown />
    </label>
  )
}
export function DeviceForm() {
  const {
    s: { settings: o, envs }
  } = useUI()
  const env = envs.find((e) => e.id === o.env)!
  return (
    <div className="form">
      <label>
        推理环境
        <Pick
          labels={envs.map((e) => e.name)}
          value={envs.indexOf(env)}
          change={(i) =>
            configure({ env: envs[i].id, device: envs[i].devices.findIndex((d) => !d.check), precision: 0 })
          }
        />
      </label>
      <label>
        计算设备
        <Pick
          labels={env.devices.map((d) =>
            d.backend ? backends[d.backend] + ' ' + d.index + ' · ' + d.name : d.name
          )}
          disabled={env.devices.map((d, i) => (d.check ? i : -1))}
          value={o.device}
          change={(device) => configure({ device })}
        />
      </label>
      <label>
        首选存储格式
        <Pick labels={precisions} value={o.precision} change={(precision) => configure({ precision })} />
      </label>
      <p>选项用于配置 NCNN。实际算术精度和逐层后端取决于模型与设备能力。</p>
    </div>
  )
}
export function ModelDialog() {
  const { s } = useUI()
  const [q, setQ] = useState('')
  return (
    <Modal title="选择模型" close={() => menu('')}>
      <Filter value={q} change={setQ} placeholder="搜索已导入的模型" />
      <div className="rows">
        {s.models
          .filter((m) => m.name.toLowerCase().includes(q.toLowerCase()))
          .map((m) => (
            <button
              key={m.id}
              className="choice"
              onClick={() => {
                void configure({ model: m.id })
                menu('')
              }}
            >
              <Box />
              {m.name}
              <small>{size(m.bytes)}</small>
              {s.settings.model === m.id && <Check />}
            </button>
          ))}
        {!s.models.length && <p>选择 .param 文件后，将匹配同名的 .bin 权重文件。</p>}
      </div>
      <button className="primary" onClick={importModel}>
        导入本地模型
      </button>
    </Modal>
  )
}
export function Photo({ entry, file }: { entry: Entry; file: string }) {
  const [url, setURL] = useState('')
  const [big, setBig] = useState(false)
  const [dims, setDims] = useState([1, 1])
  useEffect(() => {
    void perform<string>('photo', file).then((v) => v && setURL(v))
  }, [file])
  const image = (
    <div className="photo">
      <img
        src={url || undefined}
        onLoad={(e) => setDims([e.currentTarget.naturalWidth, e.currentTarget.naturalHeight])}
      />
      {entry.boxes && (
        <svg viewBox={'0 0 ' + dims.join(' ')}>
          {entry.boxes.map((b, i) => (
            <g key={i} style={{ filter: 'drop-shadow(0 1px 2px black)' }}>
              <rect
                x={b.x}
                y={b.y}
                width={b.w}
                height={b.h}
                fill="none"
                stroke="#f5f5f5"
                strokeWidth={dims[0] / 350}
              />
              <text x={b.x} y={b.y + 18} fill="#f5f5f5" fontSize={dims[0] / 30}>
                {b.label}
              </text>
            </g>
          ))}
        </svg>
      )}
    </div>
  )
  return (
    <>
      <button onClick={() => setBig(true)}>{image}</button>
      {big && (
        <Modal title="图片预览" wide close={() => setBig(false)}>
          {image}
          <button className="btn" onClick={() => perform('savePhoto', file)}>
            另存为 PNG
          </button>
        </Modal>
      )}
    </>
  )
}
