import { Copy, FileAudio, Film, Settings2 } from 'lucide-react'
import { h3Defaults, type H3Settings } from '../../protocol/h3'
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import {
  Box,
  Type,
  Image as Photo,
  Monitor,
  Trash2,
  Maximize,
  Plus,
  Minus,
  Search,
  SlidersHorizontal,
  ChevronRight,
  CheckCircle2,
  LoaderCircle,
  TriangleAlert,
  Clapperboard,
  Unplug,
  Workflow
} from 'lucide-react'
import { taskActive, type Entry } from '../../protocol'
import {
  connect,
  isMedia,
  nodeSpec,
  modes,
  switchMode,
  putNode,
  kinds,
  matching,
  type Component,
  type Graph,
  type Pin,
  type Vertex,
  type Wire
} from '../../protocol/blueprint'
import { problem, toast } from './ui'
import type { Side, Tab, Catalog } from './blueprint-panels'

type Point = { x: number; y: number }
type Port = { id: string; side: Side; key: string }
type View = Point & { zoom: number }
type Drag = { start: Point; view: View; node?: Vertex; pin?: Port }
export type Menu = { at?: Point }
const width = 250,
  first = 66,
  step = 32
const height = (spec?: Component) =>
  92 + (spec?.h3 ? 42 : 0) + step * Math.max(1, spec?.inputs.length ?? 0, spec?.outputs.length ?? 0)
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
const snap = (v: number) => clamp(Math.round(v / 8) * 8, -50000, 50000)
function curve(a: Point, b: Point) {
  const d = Math.max(52, Math.abs(b.x - a.x) * 0.52)
  return (
    'M ' +
    a.x +
    ' ' +
    a.y +
    ' C ' +
    (a.x + d) +
    ' ' +
    a.y +
    ' ' +
    (b.x - d) +
    ' ' +
    b.y +
    ' ' +
    b.x +
    ' ' +
    b.y
  )
}
const icon = (id: string, spec?: Component) =>
  spec?.h3
    ? Clapperboard
    : id === 'text'
      ? Type
      : id === 'image'
        ? Photo
        : id === 'audio'
          ? FileAudio
          : id === 'video'
            ? Film
            : id === 'preview'
              ? Monitor
              : Box
const portAt = (el: Element | null): Port | undefined => {
  const p = el?.closest<HTMLElement>('[data-port]')?.dataset
  if (p?.port && p.vertex && p.side) return { id: p.vertex, side: p.side as Side, key: p.port }
}

type Props = {
  graph: Graph
  table: Catalog
  change: (g: Graph) => void
  edit: (id: string, side: Tab) => void
  pick: (node: Vertex) => void
  selected: string
  select: (id: string) => void
  defaults: H3Settings
  result?: Entry
  show: (node?: string) => void
  menu?: Menu
  open: (m?: Menu) => void
  undo: (forward: boolean) => void
}
export function Canvas({
  graph: g,
  table,
  change,
  edit,
  pick,
  selected,
  select,
  defaults,
  result,
  show,
  menu,
  open,
  undo
}: Props) {
  const board = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | undefined>(undefined)
  const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 1 })
  const [moving, move] = useState<Vertex>()

  const [wire, mark] = useState<Wire>()
  const [pending, begin] = useState<Port>()
  const [mouse, point] = useState<Point>()
  const [filter, search] = useState('')
  const nodes = g.nodes.map((n) => (n.id === moving?.id ? moving : n))
  const at = (id: string) => nodes.find((n) => n.id === id)
  const scale = view.zoom
  function world(p: Point) {
    return { x: (p.x - view.x) / scale, y: (p.y - view.y) / scale }
  }
  function local(e: { clientX: number; clientY: number }) {
    const box = board.current!.getBoundingClientRect()
    return { x: e.clientX - box.left, y: e.clientY - box.top }
  }
  function zoom(amount: number, p?: Point) {
    const box = board.current!
    const origin = p ?? { x: box.clientWidth / 2, y: box.clientHeight / 2 }
    const target = world(origin)
    const next = clamp(amount, 0.25, 2)
    setView({ x: origin.x - next * target.x, y: origin.y - next * target.y, zoom: next })
  }
  function fit() {
    const box = board.current!
    if (!box.clientWidth || !box.clientHeight) return
    if (!g.nodes.length) return setView({ x: 0, y: 0, zoom: 1 })
    const x = Math.min(...g.nodes.map((n) => n.x)),
      y = Math.min(...g.nodes.map((n) => n.y))
    const w = Math.max(...g.nodes.map((n) => n.x + width)) - x,
      h = Math.max(...g.nodes.map((n) => n.y + height(nodeSpec(table, n)))) - y
    const z = clamp(Math.min((box.clientWidth - 80) / w, (box.clientHeight - 118) / h), 0.25, 1.12)
    setView({
      x: (box.clientWidth - w * z) / 2 - x * z,
      y: (box.clientHeight - h * z) / 2 - y * z - 10,
      zoom: z
    })
  }
  const latestFit = useRef(fit)
  latestFit.current = fit
  useLayoutEffect(() => {
    fit()
    const box = board.current!
    let last = box.clientWidth
    const observer = new ResizeObserver(() => {
      if (!box.clientWidth) return
      if (box.clientWidth < last) latestFit.current()
      last = box.clientWidth
    })
    observer.observe(box)
    return () => observer.disconnect()
  }, [g.id])
  useEffect(() => {
    if (menu) search('')
  }, [menu])
  function cancel() {
    begin(undefined)
    point(undefined)
    move(undefined)
    drag.current = undefined
    mark(undefined)
    open()
  }
  function remove(id: string) {
    change({
      ...g,
      nodes: g.nodes.filter((n) => n.id !== id),
      links: g.links.filter((w) => w.from !== id && w.to !== id)
    })
    cancel()
    select('')
  }
  function unlink(w: Wire) {
    change({ ...g, links: g.links.filter((l) => l !== w) })
    cancel()
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!board.current?.clientWidth || document.querySelector('[role="dialog"]')) return
      if (e.key === 'Escape') {
        cancel()
        select('')
        return
      }
      if ((e.target as HTMLElement)?.matches('input,textarea,select')) return
      if (e.key.toLowerCase() === 'f' && !e.ctrlKey) fit()
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault()
        const node = at(selected)
        if (node) add(node.mod, node)
        return
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (wire) unlink(wire)
        else if (selected && at(selected)) remove(selected)
      }
      if (e.ctrlKey && ['z', 'y'].includes(e.key.toLowerCase())) {
        e.preventDefault()
        cancel()
        undo(e.shiftKey || e.key.toLowerCase() === 'y')
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  })
  function pinPos(p: Port) {
    const n = at(p.id)
    if (!n) return
    const spec = nodeSpec(table, n)
    const index = spec?.[p.side].findIndex((pin) => pin.key === p.key) ?? -1
    if (index < 0) return
    return {
      x: n.x + (p.side === 'outputs' ? width : 0),
      y: n.y + first + (spec?.h3 ? 42 : 0) + step * index
    }
  }
  function pair(a: Port, b: Port) {
    if (a.side === b.side) return toast('请把输出端口连接到输入端口', true)
    const [out, input] = a.side === 'outputs' ? [a, b] : [b, a]
    try {
      change(connect(g, { from: out.id, out: out.key, to: input.id, input: input.key }, table))
    } catch (e) {
      problem(e)
    }
  }
  function clickPin(p: Port) {
    if (pending) {
      if (pending.id !== p.id || pending.key !== p.key || pending.side !== p.side) pair(pending, p)
      cancel()
    } else {
      begin(p)
      point(undefined)
    }
  }
  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 && e.button !== 1) return
    const target = e.target as Element
    if (target.closest('.bpFloating,.bpPalette')) return
    open()
    const pin = portAt(target)
    const id = target.closest<HTMLElement>('[data-node]')?.dataset.node
    if (e.button === 0 && !pin && target.closest('button,select,[data-edge]')) return
    mark(undefined)
    if (e.button === 0 && pin && pending) {
      clickPin(pin)
      return
    }
    const node = e.button === 0 && id ? at(id) : undefined
    if (!pin) select(node?.id ?? '')
    begin(pin)
    point(undefined)
    drag.current = { start: local(e), view, node, pin }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function motion(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current,
      p = local(e)
    if (pending || d?.pin) point(world(p))
    if (!d || d.pin) return
    const dx = p.x - d.start.x,
      dy = p.y - d.start.y
    if (d.node) move({ ...d.node, x: snap(d.node.x + dx / scale), y: snap(d.node.y + dy / scale) })
    else setView({ ...d.view, x: d.view.x + dx, y: d.view.y + dy })
  }
  function up(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d) return
    drag.current = undefined
    if (d.pin) {
      const end = portAt(document.elementFromPoint(e.clientX, e.clientY))
      const p = local(e)
      if (Math.hypot(p.x - d.start.x, p.y - d.start.y) > 4) {
        if (end) pair(d.pin, end)
        cancel()
      }
    } else if (moving) {
      change({ ...g, nodes })
      move(undefined)
    }
  }
  function add(mod: string, copy?: Vertex) {
    if (g.nodes.length >= 48) return toast('每张蓝图最多 48 个组件', true)
    const box = board.current!
    const spot = world(menu?.at ?? { x: box.clientWidth / 2, y: box.clientHeight / 2 })
    const added: Vertex = copy
      ? {
          ...copy,
          id: crypto.randomUUID(),
          title: (copy.title || table.get(mod)?.name || '组件').slice(0, 44) + ' 副本'
        }
      : {
          id: crypto.randomUUID(),
          mod,
          x: 0,
          y: 0,
          values: {},
          outputs: {},
          h3: table.get(mod)?.h3 ? defaults : undefined
        }
    const h = height(nodeSpec(table, added))
    let x = snap(copy ? copy.x + width + 64 : spot.x - width / 2),
      y = snap(copy ? copy.y : spot.y - h / 2)
    for (let i = 0; i < g.nodes.length; i++) {
      const obstacle = g.nodes.find(
        (n) => Math.abs(n.x - x) < width + 16 && y < n.y + height(nodeSpec(table, n)) + 16 && y + h + 16 > n.y
      )
      if (!obstacle) break
      y = snap(obstacle.y + height(nodeSpec(table, obstacle)) + 32)
    }
    const node: Vertex = { ...added, x, y }
    change({ ...g, nodes: [...g.nodes, node] })
    cancel()
    select(node.id)
    // Pan just enough to reveal the new node, keeping the source in view when possible.
    function reveal(origin: number, start: number, size: number, available: number) {
      const min = 24 - start * scale
      const max = available - 24 - (start + size) * scale
      return min > max ? min : clamp(origin, min, max)
    }
    setView({
      x: reveal(view.x, x, width, box.clientWidth),
      y: reveal(view.y, y, h, box.clientHeight - 52),
      zoom: scale
    })
  }
  const start = pending && pinPos(pending)
  const origin =
    pending &&
    at(pending.id) &&
    nodeSpec(table, at(pending.id)!)?.[pending.side].find((p) => p.key === pending.key)
  function pinButton(n: Vertex, p: Pin, side: Side) {
    const left = side === 'inputs'
    const attached = g.links.filter((l) =>
      left ? l.to === n.id && l.input === p.key : l.from === n.id && l.out === p.key
    )
    const active = pending?.id === n.id && pending.side === side && pending.key === p.key
    const valid =
      origin &&
      pending &&
      pending.id !== n.id &&
      pending.side !== side &&
      (left ? matching(origin, p) : matching(p, origin))
    const label = (!left && n.outputs[p.key]?.label) || p.label
    return (
      <button
        key={p.key}
        className="bpPin"
        data-port={p.key}
        data-side={side}
        data-vertex={n.id}
        title={(left ? '输入' : '输出') + ' · ' + label + ' / ' + kinds[p.type]}
        data-kind={p.type}
        data-on={!!attached.length}
        data-ready={!!valid || active}
        onClick={(e) => {
          if (!e.detail) clickPin({ id: n.id, key: p.key, side })
        }}
      >
        <i />
        <span>
          {label}
          {attached.length > 1 ? ' ×' + attached.length : ''}
        </span>
      </button>
    )
  }
  const candidates = [...table].filter(([id, s]) =>
    (id + s.name).toLowerCase().includes(filter.toLowerCase())
  )
  const broken = g.links.filter(
    (w) =>
      !pinPos({ id: w.from, side: 'outputs', key: w.out }) ||
      !pinPos({ id: w.to, side: 'inputs', key: w.input })
  )
  const showResult = !!result && result.status === '已完成'
  return (
    <div
      ref={board}
      className="bpCanvas"
      data-wiring={!!pending}
      aria-label="蓝图画布"
      style={{
        backgroundPosition: view.x + 'px ' + view.y + 'px',
        backgroundSize: [16, 16, 96, 96].map((n) => scale * n + 'px ' + scale * n + 'px').join(',')
      }}
      onPointerDown={down}
      onPointerMove={motion}
      onPointerUp={up}
      onPointerCancel={cancel}
      onWheel={(e) => {
        if (!(e.target as Element).closest('.bpPalette') && !drag.current)
          zoom(scale * Math.exp(-e.deltaY * 0.0013), local(e))
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        if ((e.target as Element).closest('.bpPalette,.bpFloating')) return
        cancel()
        open({ at: local(e) })
      }}
    >
      <div
        className="bpWorld"
        style={{ transform: 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + scale + ')' }}
      >
        <svg className="bpWires" aria-label="连线">
          {g.links.map((w) => {
            const a = pinPos({ id: w.from, key: w.out, side: 'outputs' }),
              b = pinPos({ id: w.to, key: w.input, side: 'inputs' })
            if (!a || !b) return null
            const d = curve(a, b)
            const busy = result?.blueprint?.current === w.to && taskActive(result.status)
            return (
              <g
                key={[w.from, w.out, w.to, w.input].join(':')}
                data-edge=""
                data-selected={wire === w}
                data-busy={!!busy}
                onClick={() => {
                  select('')
                  mark(w)
                  begin(undefined)
                }}
                onContextMenu={(e) => {
                  e.stopPropagation()
                  e.preventDefault()
                  unlink(w)
                }}
              >
                <title>右键断开连线</title>
                <path d={d} />
                <path d={d} />
                <path d={d} />
              </g>
            )
          })}
          {pending && start && mouse && (
            <path
              className="bpDraft"
              d={pending.side === 'inputs' ? curve(mouse, start) : curve(start, mouse)}
            />
          )}
        </svg>

        {nodes.map((n, i) => {
          const spec = nodeSpec(table, n),
            Icon = icon(n.mod, spec)
          const done = result?.blueprint?.done.includes(n.id)
          const active = result?.blueprint?.current === n.id
          const name = spec?.name ?? (n.title || '缺失组件')
          const status = !spec
            ? '已停用或卸载 · #' + n.mod
            : active
              ? result?.status
              : done
                ? '已完成'
                : undefined
          const settings = (side: Tab) => {
            cancel()
            select(n.id)
            edit(n.id, side)
          }
          const clip = result?.blueprint?.clips?.find((c) => c.node === n.id)
          const hint = clip?.report
            ? clip.video
              ? '播放成片'
              : '查看预估'
            : n.mod === 'text'
              ? String(n.values.text || '输入文本…')
              : isMedia(n.mod)
                ? n.asset?.name || '选择' + kinds[n.mod] + '…'
                : n.mod === 'preview'
                  ? showResult
                    ? result?.layers?.find((r) => r.node === n.id)?.text || '查看结果'
                    : '运行后查看结果'
                  : spec?.h3
                    ? n.values.estimate
                      ? '内存预估'
                      : n.h3
                        ? n.h3.width + ' × ' + n.h3.height + ' · ' + n.h3.frames + ' 帧'
                        : '使用工作区参数'
                    : '配置输入与输出'
          return (
            <div
              key={n.id}
              data-node={n.id}
              className="bpNode"
              data-selected={selected === n.id}
              data-status={active ? result?.status : done ? '已完成' : undefined}
              style={{ left: n.x, top: n.y, height: height(spec), width, zIndex: selected === n.id ? 2 : 1 }}
              onDoubleClick={(e) => {
                if (!(e.target as Element).closest('button,select')) settings('properties')
              }}
              onContextMenu={(e) => {
                e.preventDefault()
                e.stopPropagation()
                const port = portAt(e.target as Element)
                if (port) return settings(port.side)
                if ((e.target as Element).closest('.bpPins')) {
                  const rect = e.currentTarget.getBoundingClientRect()
                  return settings(e.clientX - rect.left < rect.width / 2 ? 'inputs' : 'outputs')
                }
                settings('properties')
              }}
            >
              <div className="bpCap">
                <Icon />
                <strong title={name}>{name}</strong>
                {active && result && taskActive(result.status) ? (
                  <LoaderCircle className="spin" />
                ) : active || !spec ? (
                  <TriangleAlert />
                ) : done ? (
                  <CheckCircle2 />
                ) : (
                  <small>{String(i + 1).padStart(2, '0')}</small>
                )}
                <button
                  className="bpGear"
                  aria-label={'属性 · ' + name}
                  title="组件属性"
                  onClick={() => settings('properties')}
                >
                  <Settings2 />
                </button>
                <button title="复制组件 (Ctrl+D)" className="bpTrash" onClick={() => add(n.mod, n)}>
                  <Copy />
                </button>
                <button title="移除组件" className="bpTrash" onClick={() => remove(n.id)}>
                  <Trash2 />
                </button>
              </div>
              {spec?.h3 && (
                <div className="bpMode">
                  <span>模式</span>
                  <select
                    aria-label="H3 生成模式"
                    value={n.h3?.mode ?? 't2va'}
                    onChange={(e) => {
                      const cfg = switchMode(n.h3 ?? h3Defaults, e.target.value as H3Settings['mode'])
                      const next = putNode(g, { ...n, h3: cfg }, table)
                      if (next.links.length < g.links.length) toast('已断开不适用的素材连线，可撤销')
                      cancel()
                      select(n.id)
                      change(next)
                    }}
                  >
                    {Object.entries(modes).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="bpPins">
                <div>{spec?.inputs.map((p) => pinButton(n, p, 'inputs'))}</div>
                <div>{spec?.outputs.map((p) => pinButton(n, p, 'outputs'))}</div>
              </div>
              <div className="bpFoot">
                {spec ? (
                  <>
                    <button title="设置输入" onClick={() => settings('inputs')}>
                      <SlidersHorizontal />
                    </button>
                    <button
                      className="bpHint"
                      title={String(hint)}
                      onClick={() =>
                        clip?.report
                          ? show(n.id)
                          : isMedia(n.mod)
                            ? pick(n)
                            : n.mod === 'preview' && result
                              ? show()
                              : settings(spec.h3 ? 'properties' : 'inputs')
                      }
                    >
                      <span>{hint}</span>
                    </button>
                    <button title="设置输出" onClick={() => settings('outputs')}>
                      <ChevronRight />
                    </button>
                  </>
                ) : (
                  <small>{status}</small>
                )}
              </div>
            </div>
          )
        })}
      </div>
      {!g.nodes.length && (
        <button className="bpEmpty bpFloating" onClick={() => open({})}>
          <Workflow />
          添加第一个组件
        </button>
      )}
      <div className="bpFloating bpZoom">
        <button title="缩小" onClick={() => zoom(scale / 1.15)}>
          <Minus />
        </button>
        <button title="原始比例" onClick={() => zoom(1)}>
          {Math.round(scale * 100)}%
        </button>
        <button title="放大" onClick={() => zoom(scale * 1.15)}>
          <Plus />
        </button>
        <button title="适应画布 (F)" onClick={fit}>
          <Maximize />
        </button>
      </div>
      {broken.length ? (
        <button
          className="bpFloating bpGuide"
          onClick={() => change({ ...g, links: g.links.filter((l) => !broken.includes(l)) })}
        >
          <Unplug />
          清除 {broken.length} 条失效连线
        </button>
      ) : wire ? (
        <button className="bpFloating bpGuide" onClick={() => unlink(wire)}>
          <Unplug />
          断开连线
        </button>
      ) : (
        <span className="bpFloating bpGuide">
          {pending ? '选择另一端口 · Esc 取消' : '右键组件看属性 · 右键端口设置输入或输出'}
        </span>
      )}
      {menu && (
        <div
          className="bpPalette"
          style={
            menu.at
              ? {
                  left: clamp(menu.at.x, 8, board.current!.clientWidth - 290),
                  top: clamp(menu.at.y, 8, board.current!.clientHeight - 346)
                }
              : { top: 12, left: 12 }
          }
        >
          <div>
            <Search />
            <input
              autoFocus
              placeholder="搜索组件或 Mod…"
              value={filter}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter')
                  e.currentTarget.parentElement?.nextElementSibling
                    ?.querySelector<HTMLButtonElement>('button:not(:disabled)')
                    ?.click()
              }}
            />
          </div>
          <section>
            {candidates.map(([id, s]) => {
              const Icon = icon(id, s)
              return (
                <button key={id} disabled={g.nodes.length >= 48} onClick={() => add(id)}>
                  <Icon />
                  <span>{s.name}</span>
                  <small>{/^\d/.test(id) ? 'Mod' : '内置'}</small>
                </button>
              )
            })}
            {!candidates.length && <p>未找到可用组件</p>}
          </section>
        </div>
      )}
    </div>
  )
}
