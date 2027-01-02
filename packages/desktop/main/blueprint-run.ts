import { z } from 'zod'
import {
  isMedia,
  type Vertex,
  type MediaKind,
  checkPin,
  literal,
  type BlueprintPlan,
  type Pin,
  type Value
} from '../../protocol/blueprint'
import type { Entry } from '../../protocol'
import type { Installed } from './store'
import type { Input } from './runtime'

type SignalValue = { type: Pin['type']; value: Value; scale?: number; asset?: string; name?: string }
export type NodeInput = {
  nodeId: string
  values: Record<string, Value>
  image?: SignalValue
  media?: (SignalValue & { type: MediaKind })[]
  handles: Set<string>
}
type Hooks = {
  task: Entry
  signal: AbortSignal
  notify: () => void
  feed?: (data: { shape: number[]; data: number[] }) => string
  image: (node: Vertex) => string
  tensor: (handle: string, preview?: boolean) => Input
  invoke: (mod: Installed, input: NodeInput) => Promise<unknown>
}
const returned = z.object({
  outputs: z
    .record(z.string().max(90), z.union([z.string().max(262144), z.number(), z.boolean()]))
    .optional(),
  text: z.string().max(262144).optional(),
  tensor: z.string().uuid().optional(),
  image: z.string().uuid().optional(),
  scale: z.number().optional()
})
// Only declared ports cross the sandbox boundary. Tensor buffers stay in the
// host and access to each handle is granted for one node at a time.
export async function runGraph(plan: BlueprintPlan<Installed>, hooks: Hooks) {
  const { task, signal, notify } = hooks
  const trace = task.blueprint!
  const links = plan.graph.links
  const values = new Map<string, SignalValue>()
  const rows: NonNullable<Entry['layers']> = []
  let image: string | undefined,
    scale: number | undefined,
    chars = 0
  function collect(name: string, v: SignalValue, port?: string) {
    let text = String(v.value)
    if (v.type === 'audio' || v.type === 'video') text = v.name ?? (v.type === 'audio' ? '音频' : '视频')
    if (v.type === 'tensor' || v.type === 'image') {
      const t = hooks.tensor(text, true)
      if (v.type === 'image' && !image) {
        image = text
        scale = v.scale
      }
      text =
        '[' +
        t.shape.join(' × ') +
        '] ' +
        (v.type === 'tensor'
          ? JSON.stringify(Array.from(t.values.slice(0, 32))) + (t.values.length > 32 ? ' …' : '')
          : '图像')
    }
    if (rows.length < 96 && chars < 262144) {
      text = text.slice(0, 262144 - chars)
      rows.push({ name, text, node: trace.current, ...(plan.feeds && port ? { port, type: v.type } : {}) })
      chars += text.length
    }
  }
  for (const { node, spec, mod } of plan.steps) {
    signal.throwIfAborted()
    trace.current = node.id
    task.text = '正在运行 ' + spec.name
    notify()
    try {
      const input: NodeInput = { nodeId: node.id, values: Object.create(null), handles: new Set() }
      for (const pin of spec.inputs) {
        const inbound = links.filter((w) => w.to === node.id && w.input === pin.key)
        if (!inbound.length) {
          const feed = pin.type === 'tensor' && plan.feeds?.get(node.id + ':' + pin.key)
          const value = feed ? hooks.feed?.(feed) : literal(node, pin)
          if (feed && typeof value === 'string') input.handles.add(value)
          checkPin(pin, value)
          if (value !== undefined) input.values[pin.key] = value
          continue
        }
        for (const wire of inbound) {
          const source = values.get(wire.from + ':' + wire.out)
          if (!source) throw Error('上游没有返回 ' + pin.label)
          checkPin(pin, source.value)
          if (node.mod === 'preview') {
            const label = node.outputs.value?.label || spec.name
            const owner = plan.steps.find((s) => s.node.id === wire.from)
            const port = owner?.spec.outputs.find((p) => p.key === wire.out)
            const origin = trace.clips?.find((c) => c.node === wire.from)?.label ?? owner?.spec.name
            const detail = owner?.node.outputs[wire.out]?.label || port?.label
            collect(inbound.length > 1 ? [label, origin, detail].filter(Boolean).join(' · ') : label, source)
            continue
          }
          if (spec.h3 && isMedia(source.type)) {
            ;(input.media ??= []).push({ ...source, type: source.type })
            if (!source.asset) input.handles.add(String(source.value))
            continue
          }
          input.values[pin.key] =
            pin.multi && Object.hasOwn(input.values, pin.key)
              ? String(input.values[pin.key]) + '\n' + String(source.value)
              : source.value
          if (
            pin.multi &&
            pin.type === 'text' &&
            String(input.values[pin.key]).length > (spec.h3 ? 8000 : 262144)
          )
            throw Error(pin.label + ' 合并后文本过长')
          if (source.type === 'tensor' || source.type === 'image') input.handles.add(String(source.value))
          if (source.type === 'image') input.image = source
        }
      }
      const sinks = links.filter((w) => w.from === node.id)
      // Files going straight to the video engine stay opaque, without decoding them to tensors.
      const direct =
        node.mod === 'image' &&
        node.asset &&
        node.outputs.image?.show !== true &&
        sinks.length > 0 &&
        sinks.every((w) => plan.steps.some((s) => s.node.id === w.to && s.spec.h3))
      const result: z.infer<typeof returned> = mod
        ? returned.parse(await hooks.invoke(mod, input))
        : node.mod === 'image'
          ? { image: direct ? node.asset!.id : hooks.image(node) }
          : isMedia(node.mod)
            ? { outputs: { [node.mod]: node.asset?.id ?? '' } }
            : node.mod === 'text'
              ? { text: String(input.values.text) }
              : {}
      signal.throwIfAborted()
      let produced = false
      for (const pin of spec.outputs) {
        const value =
          result.outputs?.[pin.key] ??
          (pin.key === 'text' || pin.key === 'image' || pin.key === 'tensor' ? result[pin.key] : undefined)
        const connected = links.some((w) => w.from === node.id && w.out === pin.key)
        const config = node.outputs[pin.key]
        if (value === undefined) {
          if (connected || pin.required || config?.show) throw Error('组件没有返回 ' + pin.label)
          continue
        }
        checkPin(pin, value)
        if (pin.type === 'tensor' || (pin.type === 'image' && !direct)) hooks.tensor(String(value))
        const v: SignalValue = {
          type: pin.type,
          value,
          scale: result.scale,
          ...(isMedia(node.mod)
            ? { asset: node.asset?.id, name: node.asset?.name }
            : spec.h3 && pin.type === 'video'
              ? { name: trace.clips?.find((c) => c.node === node.id)?.video ?? task.video }
              : {})
        }
        values.set(node.id + ':' + pin.key, v)
        produced = true
        if (config?.show ?? !connected) collect(config?.label || spec.name + ' · ' + pin.label, v, pin.key)
      }
      if (mod && !produced && spec.outputs.length) throw Error('没有返回已声明的输出')
      trace.done.push(node.id)
      task.layers = rows.slice()
      notify()
    } catch (e) {
      throw Error(
        spec.name +
          ' #' +
          (plan.graph.nodes.indexOf(node) + 1) +
          ' · ' +
          (e instanceof Error ? e.message : String(e))
      )
    }
  }
  trace.current = undefined
  task.layers = rows
  return { text: rows.length ? '已收集 ' + rows.length + ' 项输出' : '蓝图已执行完毕', image, scale }
}
