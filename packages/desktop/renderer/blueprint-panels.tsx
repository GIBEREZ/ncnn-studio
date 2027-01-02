import { useEffect, useState } from 'react'
import {
  Cable,
  Download,
  FolderOpen,
  Unplug,
  X,
  ArrowUp,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Trash2,
  Copy
} from 'lucide-react'
import { taskActive, type Entry } from '../../protocol'
import { h3Defaults, type Asset } from '../../protocol/h3'
import {
  connect,
  isMedia,
  nodeSpec,
  putNode,
  type MediaKind,
  literal,
  matching,
  kinds,
  type Graph,
  type Vertex,
  type Pin,
  type Component,
  type Value
} from '../../protocol/blueprint'
import { Modal, perform, problem, toast, formatDate } from './ui'
import { Preview } from './project-ui'

import { VideoControls, videoDefaults } from './video-kit'
export type Tab = Side | 'properties'
export type Side = 'inputs' | 'outputs'
export type Catalog = Map<string, Component>
function Constant({ pin: p, value, change }: { pin: Pin; value?: Value; change: (v: Value) => void }) {
  const f = p.field
  if (p.type === 'boolean')
    return (
      <label className="line">
        <input type="checkbox" checked={!!value} onChange={(e) => change(e.target.checked)} />
        启用
      </label>
    )
  if (p.type === 'number')
    return (
      <input
        aria-label={p.label}
        type="number"
        min={f?.min}
        max={f?.max}
        step={f?.step ?? 'any'}
        value={String(value ?? 0)}
        onChange={(e) => change(Number(e.target.value))}
      />
    )
  if (f?.options)
    return (
      <select aria-label={p.label} value={String(value)} onChange={(e) => change(e.target.value)}>
        {f.options.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    )
  if (p.type === 'text')
    return (
      <textarea
        aria-label={p.label}
        rows={3}
        maxLength={16384}
        placeholder="输入文本…"
        value={String(value ?? '')}
        onChange={(e) => change(e.target.value)}
      />
    )
  return <small>从其他组件连接{kinds[p.type]}输出</small>
}

type SettingsProps = {
  graph: Graph
  id: string
  side: Tab
  table: Catalog
  save: (g: Graph) => void
  close: () => void
  pick: (n: Vertex) => void
  tab: (side: Tab) => void
}
export function PinSettings({ graph: g, id, side, table, save: set, close, pick, tab }: SettingsProps) {
  const node = g.nodes.find((n) => n.id === id)!
  const spec = nodeSpec(table, node)
  const [assets, remember] = useState<Asset[]>([])
  const [loaded, ready] = useState(false)
  useEffect(() => {
    let live = true
    if (spec?.h3)
      void perform<{ assets: Asset[] }>('h3Library').then((info) => {
        if (live) {
          remember(info?.assets ?? [])
          ready(true)
        }
      })
    return () => {
      live = false
    }
  }, [spec?.h3])
  const patch = (fields: Partial<Vertex>) => {
    const next = putNode(g, { ...node, ...fields }, table)
    if (next.links.length < g.links.length) toast('已断开不适用的连线，可撤销')
    set(next)
  }
  const assign = (key: string, v: Value) => patch({ values: { ...node.values, [key]: v } })
  const name = (n: Vertex) =>
    (n.title?.trim() || n.asset?.name || table.get(n.mod)?.name || '缺失组件') +
    ' · ' +
    (g.nodes.indexOf(n) + 1)
  const left = side !== 'outputs'
  const properties = side === 'properties'
  const incoming = g.links.filter((w) => w.to === id)
  const wired = incoming
    .filter((w) => isMedia(w.input))
    .map((w) => ({ id: w.from, kind: w.input as MediaKind }))
  const list = spec ? (left ? spec.inputs : spec.outputs) : []
  const cfg = node.h3 ?? h3Defaults
  return (
    <aside className="bpInspector" aria-label="组件属性">
      <div className="bpInspectHead line">
        <SlidersHorizontal />
        <strong className="grow" title={spec?.name}>
          {spec?.name ?? '组件不可用'}
        </strong>
        <button className="icon" title="关闭属性" onClick={close}>
          <X />
        </button>
      </div>
      <div className="bpInspectTabs tabs">
        {(['properties', 'inputs', 'outputs'] as const).map((key, i) => (
          <button
            key={key}
            className={key === side ? 'on' : ''}
            aria-pressed={side === key}
            onClick={() => tab(key)}
          >
            {['属性', '输入', '输出'][i]}
          </button>
        ))}
      </div>
      <div className="bpInspectBody form bpSettings" key={side}>
        {properties && (
          <label>
            组件名称
            <input
              placeholder={table.get(node.mod)?.name}
              maxLength={48}
              value={node.title ?? ''}
              onChange={(e) => patch({ title: e.target.value })}
            />
          </label>
        )}
        {!spec && <small>请先在「我的应用」中启用此 Mod。</small>}
        {left && isMedia(node.mod) && (
          <div className="bpField">
            <strong>{node.asset?.name || '尚未选择文件'}</strong>
            <button className="btn" onClick={() => pick(node)}>
              <FolderOpen />
              选择{kinds[node.mod as MediaKind]}
            </button>
            {node.asset && (
              <button className="btn compact" onClick={() => patch({ asset: undefined })}>
                清除引用
              </button>
            )}
          </div>
        )}
        {spec?.h3 && side !== 'inputs' && (
          <>
            {properties && (
              <button
                className="btn compact"
                onClick={async () => {
                  const base = await videoDefaults()
                  const lib = await perform<{ assets: Asset[] }>('h3Library')
                  if (lib) remember(lib.assets)
                  patch({ h3: base, destination: undefined })
                }}
              >
                <RotateCcw />
                重新继承工作区参数
              </button>
            )}
            <label className="line bpEstimate">
              <input
                type="checkbox"
                checked={node.values.estimate === true}
                onChange={(e) => assign('estimate', e.target.checked)}
              />
              只预估内存，不生成视频
            </label>
          </>
        )}
        {list.length === 0 && !isMedia(node.mod) && <small>该组件没有{left ? '输入' : '输出'}端口。</small>}
        {list.map((p) => {
          const incomingPin = incoming.filter((w) => w.input === p.key)
          const inbound = incomingPin[0]
          const outgoing = g.links.filter((w) => w.from === id && w.out === p.key)
          const config = node.outputs[p.key] ?? {}
          const output = (v: typeof config) =>
            patch({ outputs: { ...node.outputs, [p.key]: { ...config, ...v } } })
          if (properties && spec?.h3 && isMedia(p.type) && !inbound) return null
          return (
            <div key={p.key} className="bpField">
              <div className="line">
                <strong className="grow" title={p.description || p.field?.description}>
                  {p.label}
                  {p.required ? ' *' : ''}
                </strong>
                <small>
                  {p.multi ? '可多连 · ' : ''}
                  {kinds[p.type]}
                </small>
              </div>
              {left ? (
                <>
                  <select
                    aria-label={'来源 · ' + p.label}
                    value={inbound && !p.multi ? inbound.from + ':' + inbound.out : ''}
                    onChange={(e) => {
                      if (!e.target.value) return
                      const [from, out] = e.target.value.split(':')
                      try {
                        set(connect(g, { from, out, to: id, input: p.key }, table))
                      } catch (e) {
                        problem(e)
                      }
                    }}
                  >
                    <option value="">
                      {p.multi
                        ? '添加来源…'
                        : ['text', 'number', 'boolean'].includes(p.type)
                          ? '手动输入'
                          : '尚未连接'}
                    </option>
                    {g.nodes
                      .filter((n) => n !== node)
                      .flatMap(
                        (n) =>
                          nodeSpec(table, n)
                            ?.outputs.filter(
                              (o) =>
                                matching(o, p) &&
                                (!p.multi || !incomingPin.some((w) => n.id === w.from && o.key === w.out))
                            )
                            .map((o) => (
                              <option key={n.id + ':' + o.key} value={n.id + ':' + o.key}>
                                {name(n)} / {n.outputs[o.key]?.label || o.label}
                              </option>
                            )) ?? []
                      )}
                  </select>
                  {incomingPin.map((w, i) => {
                    const upstream = g.nodes.find((x) => x.id === w.from)!
                    return (
                      <div className="bpSource" key={w.from + ':' + w.out}>
                        <small title={name(upstream)}>
                          {i + 1} · {name(upstream)}
                        </small>
                        {i > 0 && (
                          <button
                            className="icon"
                            title="上移来源"
                            onClick={() => {
                              const links = [...g.links],
                                a = links.indexOf(w),
                                b = links.indexOf(incomingPin[i - 1])
                              links[a] = links[b]
                              links[b] = w
                              set({ ...g, links })
                            }}
                          >
                            <ArrowUp />
                          </button>
                        )}
                        <button
                          className="icon"
                          title="断开连接"
                          onClick={() => set({ ...g, links: g.links.filter((l) => l !== w) })}
                        >
                          <Unplug />
                        </button>
                      </div>
                    )
                  })}
                  {!inbound && <Constant pin={p} value={literal(node, p)} change={(v) => assign(p.key, v)} />}
                </>
              ) : (
                <>
                  <input
                    aria-label={'输出名称 · ' + p.label}
                    placeholder={p.label}
                    maxLength={48}
                    value={config.label ?? ''}
                    onChange={(e) => output({ label: e.target.value })}
                  />
                  <select
                    aria-label={'收集 · ' + p.label}
                    value={config.show === undefined ? 'auto' : String(config.show)}
                    onChange={(e) =>
                      output({ show: e.target.value === 'auto' ? undefined : e.target.value === 'true' })
                    }
                  >
                    <option value="auto">自动 · 无下游连接时显示结果</option>
                    <option value="true">始终显示在运行结果中</option>
                    <option value="false">仅传给下游组件</option>
                  </select>
                  <select
                    aria-label={'连接到 · ' + p.label}
                    value=""
                    onChange={(e) => {
                      if (!e.target.value) return
                      const [to, input] = e.target.value.split(':')
                      try {
                        set(connect(g, { from: id, out: p.key, to, input }, table))
                      } catch (e) {
                        problem(e)
                      }
                    }}
                  >
                    <option value="">添加下游连接…</option>
                    {g.nodes
                      .filter((n) => n !== node)
                      .flatMap(
                        (n) =>
                          nodeSpec(table, n)
                            ?.inputs.filter(
                              (i) =>
                                matching(p, i) && !outgoing.some((w) => w.to === n.id && w.input === i.key)
                            )
                            .map((i) => (
                              <option key={n.id + ':' + i.key} value={n.id + ':' + i.key}>
                                {name(n)} / {i.label}
                                {!i.multi && g.links.some((w) => w.to === n.id && w.input === i.key)
                                  ? ' · 替换连接'
                                  : ''}
                              </option>
                            )) ?? []
                      )}
                  </select>
                  {outgoing.map((w) => {
                    const n = g.nodes.find((n) => n.id === w.to)!
                    return (
                      <div className="line" key={w.to + w.input}>
                        <Cable />
                        <small className="grow">
                          {name(n)} /{' '}
                          {nodeSpec(table, n)?.inputs.find((q) => q.key === w.input)?.label || w.input}
                        </small>
                        <button
                          className="icon"
                          title="断开连接"
                          onClick={() => set({ ...g, links: g.links.filter((l) => l !== w) })}
                        >
                          <Unplug />
                        </button>
                      </div>
                    )
                  })}
                </>
              )}
            </div>
          )
        })}
        {properties &&
          spec?.h3 &&
          (loaded ? (
            <div className="hPanel bpVideo">
              <VideoControls
                cfg={cfg}
                patch={(v) => patch({ h3: { ...cfg, ...v } })}
                assets={assets}
                remember={remember}
                adapterLabel="π-H3"
                node={{ id: node.destination, changeFolder: (destination) => patch({ destination }), wired }}
              />
            </div>
          ) : (
            <small>正在读取工作区…</small>
          ))}
      </div>
    </aside>
  )
}

export function RunResult({ entry: e, close, node }: { entry: Entry; close: () => void; node?: string }) {
  const [chosen, choose] = useState(node ?? '')
  const clips = e.blueprint?.clips ?? []
  const clip =
    clips.find((c) => c.node === chosen) ??
    clips.find((c) => c.node === e.blueprint?.current) ??
    clips.findLast((c) => c.report) ??
    clips[0]
  const focus = clip ? { id: e.id, clip: clip.id } : e.id
  const clipEntry: Entry | undefined = clip
    ? {
        ...e,
        id: clip.id,
        video: clip.video,
        h3: clip.h3,
        date: clip.started ?? e.date,
        layers: undefined,
        text: clip.report ?? (e.blueprint?.current === clip.node ? e.text : '节点未运行'),
        status: clip.report
          ? '已完成'
          : e.blueprint?.current === clip.node
            ? e.status
            : taskActive(e.status)
              ? '等待中'
              : '未运行'
      }
    : undefined
  const [src, set] = useState<string>()
  useEffect(() => {
    if (e.image) void perform<string>('photo', e.image).then(set)
  }, [e.image])
  const active = taskActive(e.status)
  return (
    <Modal title={e.app + ' · ' + e.status} close={close} wide={!!e.h3 || !!src}>
      <small>
        {formatDate(e.date)}　{e.info}　{e.blueprint?.done.length} / {e.blueprint?.total} 个组件
      </small>
      <div className="bpResults">
        {clips.length > 0 && (
          <div className="bpClips" role="group" aria-label="视频节点结果">
            {clips.map((c) => (
              <button
                key={c.id}
                className="btn compact"
                aria-pressed={clip?.id === c.id}
                onClick={() => choose(c.node)}
              >
                {c.label} ·{' '}
                {c.video
                  ? '已生成'
                  : c.report
                    ? '已预估'
                    : c.node === e.blueprint?.current
                      ? e.status
                      : '未运行'}
              </button>
            ))}
            {active && chosen && (
              <button className="btn compact" onClick={() => choose('')}>
                跟随运行
              </button>
            )}
          </div>
        )}
        {clipEntry && clip ? (
          <>
            {clip.started ? (
              <div className="hViewer">
                <Preview key={clip.id} owner={e.id} entry={clipEntry} />
              </div>
            ) : (
              <pre>{clipEntry.text}</pre>
            )}
            {e.status === '失败' && e.text !== clipEntry.text && <pre className="danger">{e.text}</pre>}
          </>
        ) : e.h3 && !e.h3.estimate && (active || e.video) ? (
          <div className="hViewer">
            <Preview entry={e} />
          </div>
        ) : (
          <pre>{e.text || e.status}</pre>
        )}
        {src && <img src={src} alt="蓝图图像输出" />}
        {e.layers?.map((r, i) => (
          <section key={i}>
            <div className="line">
              <strong className="grow">{r.name}</strong>
              <button
                className="icon"
                title="复制结果"
                onClick={() => void navigator.clipboard.writeText(r.text).catch(problem)}
              >
                <Copy />
              </button>
            </div>
            {clips.some((c) => c.h3.estimate && c.report === r.text) ? (
              <details>
                <summary>查看原始预估报告</summary>
                <pre>{r.text}</pre>
              </details>
            ) : (
              <pre>{r.text}</pre>
            )}
          </section>
        ))}
      </div>
      <div className="actions wrap">
        {!active && (
          <button
            className="icon"
            title="删除本次运行记录"
            onClick={async () => {
              await perform('removeSession', e.session)
              close()
            }}
          >
            <Trash2 />
          </button>
        )}
        <div className="grow" />
        {active && (
          <button className="btn" onClick={() => perform('cancel', e.id)}>
            <Square />
            取消任务
          </button>
        )}
        {e.image && (
          <button className="btn" onClick={() => perform('savePhoto', e.image)}>
            <Download />
            保存图片
          </button>
        )}
        {(clipEntry ?? e).video && (
          <button className="btn" onClick={() => perform('h3Save', focus, '视频已保存')}>
            <Download />
            另存视频
          </button>
        )}
        {(clipEntry ?? e).video && (
          <button className="btn" onClick={() => perform('h3Reveal', focus)}>
            <FolderOpen />
            显示视频文件
          </button>
        )}
        <button className="primary" onClick={close}>
          完成
        </button>
      </div>
    </Modal>
  )
}
