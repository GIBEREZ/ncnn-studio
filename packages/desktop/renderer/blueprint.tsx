import { PanelRight } from 'lucide-react'
import { h3Defaults, type H3Settings } from '../../protocol/h3'
import { videoDefaults } from './video-kit'
import { useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  Workflow,
  Plus,
  Play,
  ListChecks,
  Square,
  Undo2,
  Redo2,
  Trash2,
  Check,
  LoaderCircle,
  ArrowLeft,
  ArrowRight
} from 'lucide-react'
import { taskActive } from '../../protocol'
import {
  blueprint,
  catalog,
  planGraph,
  putNode,
  isMedia,
  type Graph,
  type Vertex
} from '../../protocol/blueprint'
import { Modal, perform, problem, useUI, toast } from './ui'
import { Queue } from './pages'
import { Canvas, type Menu } from './blueprint-canvas'
import { PinSettings, RunResult, type Tab } from './blueprint-panels'
import './blueprint.css'

function blank(name: string): Graph {
  return { id: crypto.randomUUID(), revision: crypto.randomUUID(), name, nodes: [], links: [] }
}
function initial(h3?: string) {
  const g = blank(h3 ? 'H3 视频生成' : '我的蓝图')
  function node(mod: string, x: number, y: number) {
    const n: Vertex = { id: crypto.randomUUID(), mod, x, y, values: {}, outputs: {} }
    g.nodes.push(n)
    return n.id
  }
  const start = node('text', 0, 72)
  const mid = h3 ? node(h3, 336, 0) : start
  const end = node('preview', h3 ? 672 : 336, 96)
  if (h3) g.links.push({ from: start, out: 'text', to: mid, input: 'prompt' })
  g.links.push({ from: mid, out: 'text', to: end, input: 'value' })
  return g
}

export function TaskCenter() {
  const { s } = useUI()
  const [graphs, list] = useState<Graph[]>([])
  const [active, focus] = useState('')
  const [queue, toggle] = useState(false)
  const [settings, edit] = useState<{ id: string; side: Tab }>()
  const [selected, select] = useState('')
  const [defaults, inherit] = useState<H3Settings>(h3Defaults)
  const [menu, open] = useState<Menu>()
  const [manage, naming] = useState(false)
  const [name, rename] = useState('')
  const [result, show] = useState('')
  const [clip, chooseClip] = useState<string>()
  const [busy, wait] = useState(false)
  const [saved, setSaved] = useState('读取中')
  const [history, historySet] = useState<{ past: Graph[]; future: Graph[] }>({ past: [], future: [] })
  const revision = useRef(0)
  const table = catalog(s.apps)
  const h3 = [...table].find(([, v]) => v.h3)?.[0]
  useEffect(() => {
    let mounted = true
    void Promise.all([
      perform<Graph[]>('blueprints'),
      h3 ? videoDefaults() : Promise.resolve(h3Defaults)
    ]).then(([data, base]) => {
      if (!mounted || !data) return
      const all = data.length ? data : [initial(h3)]
      inherit(base)
      list(
        all.map((g) => ({
          ...g,
          nodes: g.nodes.map((n) => (n.mod === h3 && !n.h3 ? { ...n, h3: base } : n))
        }))
      )
      focus(all[0].id)
      setSaved(data.length ? '已保存' : '自动保存')
    })
    return () => {
      mounted = false
    }
  }, [])
  const g = graphs.find((t) => t.id === active)
  const entry = s.entries.find((e) => e.id === result)
  const latest = s.entries.find((e) => e.blueprint?.id === active)
  const running = s.entries.find((e) => e.blueprint?.id === active && taskActive(e.status))
  const count = s.entries.filter((e) => taskActive(e.status)).length
  async function persist(graph: Graph) {
    const current = ++revision.current
    setSaved('保存中')
    const ok = await perform<boolean>('saveBlueprint', graph)
    if (current === revision.current) setSaved(ok ? '已保存' : '保存失败')
    return ok
  }
  function change(graph: Graph, record = true) {
    if (!g) return
    const parsed = blueprint.safeParse(graph)
    if (!parsed.success) return toast(parsed.error.issues[0].message, true)
    if (
      record &&
      (graph.links !== g.links ||
        graph.nodes.some(
          (n, i) =>
            n.title !== g.nodes[i]?.title ||
            n.values !== g.nodes[i]?.values ||
            n.outputs !== g.nodes[i]?.outputs ||
            n.h3 !== g.nodes[i]?.h3 ||
            n.destination !== g.nodes[i]?.destination ||
            n.asset !== g.nodes[i]?.asset
        ))
    )
      parsed.data.revision = crypto.randomUUID()
    if (record) historySet({ past: [...history.past.slice(-39), g], future: [] })
    list(graphs.map((x) => (x.id === active ? parsed.data : x)))
    void persist(parsed.data)
  }
  function undo(forward: boolean) {
    if (!g) return
    const a = forward ? 'future' : 'past',
      b = forward ? 'past' : 'future'
    const prev = history[a].at(-1)
    if (prev) {
      historySet({ ...history, [a]: history[a].slice(0, -1), [b]: [...history[b], g] })
      change(prev, false)
    }
  }
  function switchTo(next: Graph, all = graphs) {
    if (next.id === active) {
      naming(false)
      return
    }
    list(all)
    focus(next.id)
    edit(undefined)
    select('')
    naming(false)
    open(undefined)
    historySet({ past: [], future: [] })
    void persist(next)
  }
  async function add() {
    const next = blank('蓝图 ' + (graphs.length + 1))
    if (g && !(await persist(g))) return
    if (graphs.length < 64) switchTo(next, [next, ...graphs])
  }
  async function run() {
    if (!g || busy) return
    wait(true)
    try {
      planGraph(g, s.apps, s.models)
      if (!(await persist(g))) return
      const id = await perform<string>('runBlueprint', { graph: g })
      if (id) toast('蓝图已加入任务队列')
    } catch (e) {
      problem(e)
    } finally {
      wait(false)
    }
  }
  async function pick(node: Vertex) {
    if (!g || !isMedia(node.mod)) return
    const asset = await perform<Vertex['asset']>('blueprintAsset', node.mod)
    if (asset) change(putNode(g, { ...node, asset }, table))
  }
  const selection = g?.nodes.find((n) => n.id === selected)
  const inspecting = settings && g?.nodes.some((n) => n.id === settings.id) ? settings : undefined
  const inspect = (id: string, side: Tab = 'properties') => {
    open(undefined)
    select(id)
    edit({ id, side })
  }
  const current = running || latest
  const previous = !!current && current.blueprint?.revision !== g?.revision
  return (
    <>
      <div className="bpToolbar">
        {queue ? (
          <button className="btn compact" onClick={() => toggle(false)}>
            <ArrowLeft />
            返回蓝图
          </button>
        ) : (
          g && (
            <>
              <button
                className="bpName"
                title="管理蓝图"
                onClick={() => {
                  open(undefined)
                  rename(g.name)
                  naming(true)
                }}
              >
                <Workflow />
                <span>{g.name}</span>
                <ChevronDown />
              </button>
              <div className="bpDivider" />
              <button className="btn compact" onClick={() => open(menu ? undefined : {})}>
                <Plus />
                添加组件
              </button>
              <button
                className="icon"
                title="撤销 (Ctrl+Z)"
                disabled={!history.past.length}
                onClick={() => undo(false)}
              >
                <Undo2 />
              </button>
              <button
                className="icon"
                title="重做 (Ctrl+Y)"
                disabled={!history.future.length}
                onClick={() => undo(true)}
              >
                <Redo2 />
              </button>
              <div className="grow" />
              <button
                className="btn compact"
                aria-pressed={!!inspecting}
                title="组件属性"
                disabled={!g.nodes.length}
                onClick={() =>
                  inspecting
                    ? edit(undefined)
                    : inspect((selection ?? g.nodes.find((n) => n.mod === h3) ?? g.nodes[0]).id)
                }
              >
                <PanelRight /> 属性
              </button>
              <button
                className="bpQueue"
                onClick={() => {
                  open(undefined)
                  toggle(true)
                }}
              >
                <ListChecks />
                任务列表{count ? ' · ' + count : ''}
              </button>
              {running ? (
                <button className="primary compact" onClick={() => perform('cancel', running.id)}>
                  <Square />
                  停止运行
                </button>
              ) : (
                <button
                  className="primary compact"
                  disabled={busy || !g.nodes.length}
                  onClick={() => {
                    open(undefined)
                    void run()
                  }}
                >
                  <Play />
                  运行蓝图
                </button>
              )}
            </>
          )
        )}
      </div>
      {g && (
        <div className="bpEditor" hidden={queue}>
          <div className="bpSplit">
            <Canvas
              key={active}
              graph={g}
              table={table}
              change={change}
              menu={menu}
              open={open}
              result={previous ? undefined : current}
              show={(node) => {
                chooseClip(node)
                if (current) show(current.id)
              }}
              edit={inspect}
              selected={selected}
              select={(id) => {
                select(id)
                if (inspecting && id) edit({ id, side: inspecting.side })
              }}
              defaults={defaults}
              undo={undo}
              pick={pick}
            />
            {settings && g.nodes.some((n) => n.id === settings.id) && (
              <PinSettings
                key={settings.id}
                {...settings}
                graph={g}
                table={table}
                save={change}
                close={() => edit(undefined)}
                tab={(side) => inspect(settings.id, side)}
                pick={pick}
              />
            )}
          </div>
          <div className="bpStatus">
            <button title="立即保存" onClick={() => persist(g)}>
              {saved === '已保存' && <Check />}
              {saved}
            </button>
            <span>
              {g.nodes.length} 个组件 · {g.links.length} 条连线
            </span>
            <div className="grow" />
            {current && (
              <button className="bpLast" onClick={() => show(current.id)} title="查看运行结果">
                {running && <LoaderCircle className="spin" />}
                <span>
                  {(previous ? '上次配置 · ' : '') +
                    current.status +
                    ' · ' +
                    (current.blueprint?.done.length ?? 0) +
                    '/' +
                    current.blueprint?.total +
                    (running ? '　' + current.text : '　查看结果')}
                </span>
                <ArrowRight />
              </button>
            )}
          </div>
        </div>
      )}
      {queue && (
        <div className="scroll">
          <div className="content">
            <Queue show={show} />
          </div>
        </div>
      )}
      {entry && (
        <RunResult
          entry={entry}
          node={clip}
          close={() => {
            show('')
            chooseClip(undefined)
          }}
        />
      )}
      {manage && g && (
        <Modal title="管理蓝图" close={() => naming(false)}>
          <div className="form">
            <div className="line">
              <input
                aria-label="蓝图名称"
                maxLength={60}
                value={name}
                onChange={(e) => rename(e.target.value)}
              />
              <button
                className="btn"
                disabled={!name.trim()}
                onClick={() => {
                  change({ ...g, name: name.trim() })
                  naming(false)
                }}
              >
                重命名
              </button>
            </div>
            {graphs.map((x) => (
              <div key={x.id} className="line">
                <button className="bpChoice grow" onClick={() => switchTo(x)}>
                  <Workflow />
                  <span>{x.name}</span>
                  {x.id === active && <Check />}
                </button>
                <small>{x.nodes.length} 个组件</small>
                <button
                  className="icon"
                  title="删除蓝图"
                  onClick={async () => {
                    if (!(await perform<boolean>('deleteBlueprint', x.id))) return
                    const rest = graphs.filter((t) => t !== x)
                    if (!rest.length) rest.push(blank('我的蓝图'))
                    if (active === x.id) switchTo(rest[0], rest)
                    else list(rest)
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
            <button className="btn" onClick={add} disabled={graphs.length >= 64}>
              <Plus />
              新建空白蓝图
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
