import { z } from 'zod'
import type { Extension, Manifest, Model } from './index'
import { h3Id, h3Settings, h3Defaults, type H3Settings } from './h3'
import { resolveSet } from './playsets'

const key = z
  .string()
  .regex(/^[a-z][a-zA-Z0-9_.-]{0,89}$/)
  .refine((s) => !Object.hasOwn(Object.prototype, s))
const uuid = z.string().uuid()
const scalar = z.union([z.string().max(16384), z.number(), z.boolean()])
export type Value = z.infer<typeof scalar>
const port = z
  .object({
    key,
    label: z.string().trim().min(1).max(48),
    description: z.string().max(300).optional(),
    type: z.enum(['text', 'number', 'boolean', 'tensor', 'image']),
    required: z.boolean().optional()
  })
  .strict()
const ports = z
  .array(port)
  .max(24)
  .refine((a) => new Set(a.map((p) => p.key)).size === a.length, '端口名称重复')
export const blueprintPorts = z.object({ inputs: ports.optional(), outputs: ports.optional() }).strict()
export type Pin = Omit<z.infer<typeof port>, 'type'> & {
  type: z.infer<typeof port>['type'] | 'any' | 'audio' | 'video'
  multi?: boolean
  field?: Manifest['fields'][number]
}
export const kinds = {
  text: '文本',
  number: '数值',
  boolean: '开关',
  tensor: '张量',
  image: '图像',
  audio: '音频',
  video: '视频',
  any: '任意'
}
export type Component = { name: string; inputs: Pin[]; outputs: Pin[]; h3?: boolean }
const coord = z.number().min(-50000).max(50000)
// Incomplete numeric input is allowed while editing. Execution uses the strict SDK schema.
const draftVideo = h3Settings.extend({
  width: z.number(),
  height: z.number(),
  frames: z.number(),
  steps: z.number(),
  gpu: z.number(),
  kv: z.number(),
  ram: z.number(),
  vram: z.number(),
  imageEdge: z.number(),
  videoEdge: z.number(),
  seed: z.string().max(20)
})
const vertex = z
  .object({
    id: uuid,
    mod: z.union([
      z.enum(['text', 'image', 'audio', 'video', 'preview']),
      z
        .string()
        .regex(/^[1-9]\d{0,19}$/)
        .refine((s) => s.length < 20 || s <= '18446744073709551615', 'ID 超出 uint64')
    ]),
    title: z.string().max(48).optional(),
    x: coord,
    y: coord,
    values: z.record(key, scalar),
    asset: z
      .object({ id: uuid, name: z.string().max(512) })
      .strict()
      .optional(),
    h3: draftVideo.optional(),
    destination: uuid.optional(),
    outputs: z.record(
      key,
      z.object({ label: z.string().max(48).optional(), show: z.boolean().optional() }).strict()
    )
  })
  .strict()
const wire = z.object({ from: uuid, out: key, to: uuid, input: key }).strict()
export const blueprint = z
  .object({
    id: uuid,
    revision: uuid.optional(),
    name: z.string().trim().min(1).max(60),
    nodes: z.array(vertex).max(48),
    links: z.array(wire).max(192)
  })
  .strict()
  .refine((g) => new Set(g.nodes.map((n) => n.id)).size === g.nodes.length, '组件 ID 重复')
  .refine((g) => JSON.stringify(g).length <= 262144, '蓝图超过 256 K 字符')
export type Graph = z.infer<typeof blueprint>
export type Vertex = z.infer<typeof vertex>
export type Wire = z.infer<typeof wire>
const text: Pin = { key: 'text', label: '文本', type: 'text' }
const image: Pin = { key: 'image', label: '图像', type: 'image' }
const prompt: Pin = { key: 'prompt', label: '提示词', type: 'text' }
export const builtins: Record<string, Component> = {
  text: { name: '文本输入', inputs: [{ ...text, label: '内容' }], outputs: [text] },
  image: { name: '图片输入', inputs: [], outputs: [image] },
  audio: { name: '音频输入', inputs: [], outputs: [{ key: 'audio', label: '音频', type: 'audio' }] },
  video: { name: '视频输入', inputs: [], outputs: [{ key: 'video', label: '视频', type: 'video' }] },
  preview: {
    name: '结果预览',
    inputs: [{ key: 'value', label: '结果', type: 'any', multi: true, required: true }],
    outputs: []
  }
}

export const modes = { t2va: '文生视频', fl2va: '图生视频 · 关键帧', ref2va: '多模态参考' } as const
export type MediaKind = 'image' | 'audio' | 'video'
export const isMedia = (s: string): s is MediaKind => s === 'image' || s === 'audio' || s === 'video'
export function nodeSpec(table: Map<string, Component>, node: Vertex) {
  const base = table.get(node.mod)
  const spec = base && node.title?.trim() ? { ...base, name: node.title.trim() } : base
  if (!spec?.h3) return spec
  const mode = node.h3?.mode ?? 't2va'
  const inputs: Pin[] = [{ ...prompt, required: true, multi: true }]
  if (mode !== 't2va') {
    inputs.push(
      { ...image, multi: true, label: mode === 'fl2va' ? '关键帧' : '参考图片' },
      { type: 'audio', key: 'audio', multi: true, label: '参考音频' }
    )
    if (mode === 'ref2va') inputs.push({ type: 'video', key: 'video', multi: true, label: '参考视频' })
  }
  const outputs: Pin[] = [...spec.outputs]
  if (!node.values.estimate) outputs.push({ type: 'video', key: 'video', label: '成片' })
  return { ...spec, inputs, outputs }
}
export function switchMode(cfg: H3Settings, mode: H3Settings['mode']): H3Settings {
  if (cfg.mode === mode) return cfg
  const refs =
    mode === 't2va'
      ? []
      : cfg.refs.filter(
          (r, i, list) =>
            r.kind === 'image' ||
            (r.kind === 'audio' && (mode === 'ref2va' || list.findIndex((a) => a.kind === 'audio') === i))
        )
  return { ...cfg, mode, refs, lastOnly: false }
}
export function putNode(g: Graph, node: Vertex, table: Map<string, Component>) {
  const spec = nodeSpec(table, node)
  const prev = g.nodes.find((n) => n.id === node.id)!
  const changed =
    spec?.h3 && (node.h3?.mode !== prev.h3?.mode || node.values.estimate !== prev.values.estimate)
  const links = changed
    ? g.links.filter(
        (l) =>
          (l.to !== node.id || spec.inputs.some((p) => p.key === l.input)) &&
          (l.from !== node.id || spec.outputs.some((p) => p.key === l.out))
      )
    : g.links
  return { ...g, links, nodes: g.nodes.map((n) => (n.id === node.id ? node : n)) }
}
export function mergedRefs(cfg: H3Settings, wired: H3Settings['refs']) {
  const refs = [...cfg.refs.filter((r) => !wired.some((w) => w.kind === r.kind)), ...wired]
  if (cfg.mode === 't2va' && refs.length) throw Error('文生视频不能接入参考素材')
  if (refs.length > 32) throw Error('最多接入 32 份素材')
  if (
    cfg.mode === 'fl2va' &&
    (!refs.some((r) => r.kind === 'image') || refs.filter((r) => r.kind === 'audio').length > 1)
  )
    throw Error('图生视频需要至少一张关键帧，最多一段音频')
  if (
    cfg.mode === 'ref2va' &&
    (!refs.length ||
      refs.filter((r) => r.kind === 'image').length > 9 ||
      refs.filter((r) => r.kind === 'audio').length > 3 ||
      refs.filter((r) => r.kind === 'video').length > 3)
  )
    throw Error('多模态参考需要素材，最多 9 张图、3 段音频和 3 段视频')
  return refs
}
// The same resolved fields drive the workspace, node inspector and external tools.
export const componentVersion = 1
export type ModComponent = Component & {
  version: typeof componentVersion
  description: string
  controls: Manifest['fields']
}
export function component(meta: Manifest): ModComponent {
  const common = { version: componentVersion, description: meta.description, controls: meta.fields } as const
  if (meta.id === h3Id)
    return {
      ...common,
      name: meta.name,
      h3: true,
      inputs: [{ ...prompt, required: true, multi: true }],
      outputs: [{ ...text, label: '生成信息' }]
    }
  const fields: Pin[] = meta.fields
    .filter((f) => f.key !== 'prompt' && key.safeParse(f.key).success)
    .map((field) => ({
      key: field.key,
      label: field.label,
      description: field.description,
      field,
      type:
        field.type === 'checkbox'
          ? 'boolean'
          : field.type === 'number' || field.type === 'slider'
            ? 'number'
            : 'text'
    }))
  const inputs: Pin[] = meta.blueprint?.inputs?.map((p) => ({
    ...p,
    field: fields.find((f) => f.key === p.key && f.type === p.type)?.field
  })) ?? [prompt, ...fields]
  if (meta.blueprint?.inputs) inputs.push(...fields.filter((f) => !inputs.some((p) => p.key === f.key)))
  if (!meta.blueprint?.inputs && meta.permissions.includes('image') && !inputs.some((i) => i.key === 'image'))
    inputs.push(image)
  const controls = [...meta.fields]
  for (const p of inputs) {
    if (p.key === 'prompt' || p.field || controls.some((f) => f.key === p.key)) continue
    if (p.type === 'text' || p.type === 'number' || p.type === 'boolean') {
      controls.push({
        key: p.key,
        label: p.label,
        description: p.description,
        type: p.type === 'boolean' ? 'checkbox' : p.type
      })
    }
  }
  const outputs = meta.blueprint?.outputs ?? [
    text,
    ...(meta.permissions.includes('inference')
      ? [{ key: 'tensor', label: '张量', type: 'tensor' as const }, image]
      : [])
  ]
  return {
    ...common,
    controls,
    name: meta.name,
    inputs: inputs.map((pin) => (pin.type === 'text' && !pin.field?.options ? { ...pin, multi: true } : pin)),
    outputs
  }
}
export function catalog(apps: Extension[]) {
  const table = new Map<string, Component>(Object.entries(builtins))
  for (const a of apps) if (a.current && a.enabled && a.workshopId) table.set(a.workshopId, component(a.meta))
  return table
}
export function controlDefault(f: Manifest['fields'][number]): Value {
  return f.value ?? f.options?.[0] ?? (f.type === 'text' ? '' : f.type === 'checkbox' ? false : (f.min ?? 0))
}
export function pinDefault(p: Pin): Value | undefined {
  if (p.field) return controlDefault(p.field)
  return p.type === 'text' ? '' : p.type === 'number' ? 0 : p.type === 'boolean' ? false : undefined
}
export function literal(n: Vertex, p: Pin): Value | undefined {
  return n.values[p.key] ?? pinDefault(p)
}
export function checkPin(pin: Pin, value: Value | undefined) {
  if (value === undefined) {
    if (pin.required) throw Error(pin.label + ' 需要输入')
    return
  }
  const f = pin.field
  if (
    (pin.type === 'number' &&
      (typeof value !== 'number' || value < (f?.min ?? -Infinity) || value > (f?.max ?? Infinity))) ||
    (pin.type === 'boolean' && typeof value !== 'boolean') ||
    (pin.type === 'text' &&
      (typeof value !== 'string' ||
        (pin.required && !value.trim()) ||
        (f?.options && !f.options.includes(value)))) ||
    ((isMedia(pin.type) || pin.type === 'tensor') && !uuid.safeParse(value).success)
  )
    throw Error(pin.label + ' 值为空、类型错误或超出范围')
}
export function matching(out: Pin, input: Pin) {
  return input.type === 'any' || input.type === out.type
}
export function orderGraph(g: Graph, table: Map<string, Component>) {
  const nodes = new Map(g.nodes.map((n) => [n.id, n]))
  const occupied = new Set<string>()
  for (const w of g.links) {
    const a = nodes.get(w.from),
      b = nodes.get(w.to)
    const start = a && nodeSpec(table, a)?.outputs.find((p) => p.key === w.out)
    const end = b && nodeSpec(table, b)?.inputs.find((p) => p.key === w.input)
    if (!start || !end) throw Error('连线端口已失效，请断开后重新连接')
    if (!matching(start, end)) throw Error(kinds[start.type] + ' 无法接入' + kinds[end.type] + '端口')
    const target = w.to + ':' + w.input + (end.multi ? ':' + w.from + ':' + w.out : '')
    if (occupied.has(target))
      throw Error(end.multi ? '同一个输入不能重复连接同一来源' : '一个输入端口只能连接一个输出')
    occupied.add(target)
  }
  const sorted: Vertex[] = []
  while (nodes.size) {
    const next = Array.from(nodes.values()).find(
      (n) => !g.links.some((w) => w.to === n.id && nodes.has(w.from))
    )
    if (!next) throw Error('不能连接自身或形成循环')
    sorted.push(next)
    nodes.delete(next.id)
  }
  return sorted
}
export function connect(g: Graph, w: Wire, table: Map<string, Component>) {
  const dest = g.nodes.find((n) => n.id === w.to)
  const multi = dest && nodeSpec(table, dest)?.inputs.find((p) => p.key === w.input)?.multi
  if (g.links.some((e) => e.to === w.to && e.input === w.input && e.from === w.from && e.out === w.out))
    return g
  const updated = {
    ...g,
    links: [...g.links.filter((e) => multi || e.to !== w.to || e.input !== w.input), w]
  }
  orderGraph(updated, table)
  return updated
}
// External tensor inputs are transient. No handles or payloads are trusted from a saved graph.
export type TensorFeeds = Map<string, { shape: number[]; data: number[] }>
export function planGraph<T extends Extension>(
  g: Graph,
  apps: T[],
  models: Model[],
  feeds?: TensorFeeds,
  active?: string[]
) {
  if (!g.nodes.length) throw Error('请先添加组件')
  const table = catalog(apps)
  const mods = new Map(apps.filter((a) => a.current && a.enabled).map((a) => [a.workshopId, a]))
  const ids = new Set<string>()
  for (const n of g.nodes) {
    const spec = nodeSpec(table, n)
    if (!spec) throw Error('请安装并启用 Mod #' + n.mod)
    if (spec.h3) {
      const parsed = h3Settings.safeParse(n.h3 ?? h3Defaults)
      if (!parsed.success) throw Error('H3 属性无效 · ' + parsed.error.issues[0].path.join('.'))
      mergedRefs(
        parsed.data,
        g.links
          .filter((w) => w.to === n.id && isMedia(w.input))
          .map((w) => ({ id: w.from, kind: w.input as MediaKind }))
      )
    }
    ids.add(n.mod)
    for (const p of spec.inputs) {
      if (
        !spec.h3 &&
        p.type === 'image' &&
        mods.has(n.mod) &&
        !mods.get(n.mod)!.meta.permissions.includes('image')
      )
        throw Error(spec.name + ' 未声明图像权限')
      if (g.links.some((w) => w.to === n.id && w.input === p.key)) continue
      if (p.type === 'tensor' && feeds?.has(n.id + ':' + p.key)) continue
      if ((p.type === 'tensor' || isMedia(p.type) || p.type === 'any') && n.values[p.key] !== undefined)
        throw Error('此端口只接受连线')
      try {
        checkPin(p, literal(n, p))
      } catch (e) {
        throw Error(spec.name + ' · ' + (e as Error).message)
      }
    }
  }
  const items = [...ids].filter((id) => mods.has(id)).map((id) => ({ id, enabled: true }))
  if (items.length) {
    if (active && items.some((i) => !active.includes(i.id))) throw Error('组件未在当前播放集中启用')
    const r = resolveSet({ ...g, items: active?.map((id) => ({ id, enabled: true })) ?? items }, apps, models)
    if (r.issues.length) throw Error(r.issues.join('；'))
  }
  return {
    graph: g,
    feeds,
    steps: orderGraph(g, table).map((node) => ({
      node,
      spec: nodeSpec(table, node)!,
      mod: mods.get(node.mod)
    }))
  }
}
export type BlueprintPlan<T extends Extension> = ReturnType<typeof planGraph<T>>
