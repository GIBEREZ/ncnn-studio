import { z } from 'zod'
import type { Manifest } from './index'
import {
  blueprint,
  component,
  componentVersion,
  pinDefault,
  type Graph,
  type Pin,
  type TensorFeeds,
  type Vertex
} from './blueprint'
import { h3Defaults, h3Settings, type Asset } from './h3'

export type Tool = { name: string; description: string; inputSchema: Record<string, unknown> }
export type Grant = Pick<Asset, 'id' | 'kind' | 'name'>
export type Connection = 'missing' | 'available' | 'connected' | 'conflict' | 'disabled' | 'unknown'
export type AgentState = {
  enabled: boolean
  clients: number
  error?: string
  endpoint: string
  config: string
  auto: boolean
  tools: Tool[]
  assets: Grant[]
  graphs: { id: string; name: string; enabled: boolean; available: boolean }[]
}
export const agentAction = z.discriminatedUnion('op', [
  z.object({ op: z.literal('enabled'), value: z.boolean() }).strict(),
  z.object({ op: z.literal('auto'), value: z.boolean() }).strict(),
  z.object({ op: z.literal('share'), kind: z.enum(['image', 'audio', 'video', 'lora']) }).strict(),
  z.object({ op: z.literal('revoke'), id: z.string().uuid() }).strict(),
  z.object({ op: z.literal('graph'), id: z.string().uuid(), value: z.boolean() }).strict(),
  z.object({ op: z.enum(['connect', 'remove', 'probe', 'test', 'state']) }).strict()
])
export type AgentAction = z.infer<typeof agentAction>
export const taskArg = z.object({ taskId: z.string().uuid() }).strict()
export const empty = z.object({}).strict()
export function schema(data: z.ZodType) {
  const { $schema, ...json } = z.toJSONSchema(data, { target: 'draft-7', io: 'input' })
  return json
}
const tensor = z
  .object({
    shape: z.array(z.number().int().positive().max(16384)).min(1).max(4),
    data: z.array(z.number().min(-3.4028234e38).max(3.4028234e38)).min(1).max(16384)
  })
  .strict()
  .refine((t) => t.shape.reduce((x, y) => x * y, 1) === t.data.length, '张量形状和元素数不符')
const uuid = z.string().uuid()
const videoArgs = h3Settings
  .omit({ models: true })
  .partial()
  .extend({
    prompt: z.string().trim().min(1).max(8000).describe('提示词'),
    estimate: z.boolean().optional().describe('仅估算资源，默认 true。生成视频请明确指定 false。')
  })
  .strict()
function input(pin: Pin): z.ZodType {
  const f = pin.field
  let value: z.ZodType
  switch (pin.type) {
    case 'boolean':
      value = z.boolean()
      break
    case 'number': {
      let n = z.number()
      if (f?.min !== undefined) n = n.min(f.min)
      if (f?.max !== undefined) n = n.max(f.max)
      value = n
      break
    }
    case 'text':
      value = f?.options
        ? z.enum(f.options)
        : pin.required
          ? z
              .string()
              .max(16384)
              .refine((v) => !!v.trim())
          : z.string().max(16384)
      break
    case 'tensor':
      value = tensor
      break
    case 'image':
      value = uuid
      break
    default:
      throw Error('不支持该输入类型')
  }
  const detail = [
    pin.label,
    pin.description || f?.description,
    pin.type === 'image' ? '使用 studio_assets 共享的图片 ID' : '',
    f?.step ? '步长 ' + f.step : ''
  ]
    .filter(Boolean)
    .join(' · ')
  return (pin.required ? value : value.optional()).describe(detail)
}

export function modTool(meta: Manifest, id: string) {
  const spec = component(meta)
  const validator = spec.h3
    ? videoArgs
    : z.object(Object.fromEntries(spec.inputs.map((p) => [p.key, input(p)]))).strict()
  const inputSchema = schema(validator)
  const props = inputSchema.properties as Record<string, Record<string, unknown>>
  if (spec.h3) {
    for (const [k, v] of Object.entries({ ...h3Defaults, estimate: true })) if (props[k]) props[k].default = v
    props.refs.description =
      '通过 studio_assets 获取共享素材的 id 和 kind。fl2va 需要图片，ref2va 需要参考素材。'
    props.loras.description = '仅使用 Studio 共享的 LoRA ID。'
  } else
    for (const p of spec.inputs) {
      const fallback = pinDefault(p)
      if (!p.required && fallback !== undefined) props[p.key].default = fallback
    }
  const outputs = spec.outputs
    .map((p) => p.key + ' (' + p.type + ')')
    .concat(spec.h3 ? ['video (video)'] : [])
  const tool: Tool = {
    name: 'mod_' + id,
    description: [
      meta.name + ' · ' + meta.id + ' · v' + meta.version,
      spec.description,
      '输出 ' + (outputs.join(', ') || '无') + '。异步运行，使用 studio_task 查询结果。'
    ]
      .filter(Boolean)
      .join('\n'),
    inputSchema
  }
  return { tool, validator }
}

export function flowTool(g: Graph) {
  const shape: Record<string, z.ZodType> = {}
  for (const [i, n] of g.nodes.entries()) {
    if (n.mod === 'text' && !g.links.some((w) => w.to === n.id))
      shape['text_' + (i + 1)] = z
        .string()
        .max(16384)
        .optional()
        .describe(n.title || '文本输入 ' + (i + 1) + '，省略时使用蓝图原值')
  }
  const validator = z.object(shape).strict()
  const tool: Tool = {
    name: 'flow_' + g.id.replaceAll('-', ''),
    description: g.name + ' · 运行已发布的蓝图，使用 studio_task 查询结果。',
    inputSchema: schema(validator)
  }
  return { tool, validator }
}

export function graphCall(g: Graph, args: unknown) {
  const inputs = flowTool(g).validator.parse(args)
  const graph = blueprint.parse(g)
  for (const [i, n] of graph.nodes.entries()) {
    const v = inputs['text_' + (i + 1)]
    if (typeof v === 'string') n.values.text = v
  }
  return { graph, feeds: new Map() as TensorFeeds }
}
export function modCall(meta: Manifest, id: string, args: unknown, grants: Grant[]) {
  const spec = component(meta)
  const n: Vertex = { id: crypto.randomUUID(), mod: id, x: 0, y: 0, values: {}, outputs: {} }
  const g: Graph = { id: crypto.randomUUID(), name: 'MCP · ' + meta.name.slice(0, 52), nodes: [n], links: [] }
  const feeds: TensorFeeds = new Map()
  function shared(id: string, kind: Asset['kind']) {
    const asset = grants.find((a) => a.id === id && a.kind === kind)
    if (!asset) throw Error('未共享的素材，请在 Agent 集成中选择文件')
    return asset
  }
  if (spec.h3) {
    const { prompt, estimate = true, ...options } = videoArgs.parse(args)
    n.h3 = h3Settings.parse({ ...h3Defaults, ...options })
    for (const ref of n.h3.refs) shared(ref.id, ref.kind)
    for (const lora of n.h3.loras) shared(lora.id, 'lora')
    n.values = { prompt, estimate }
  } else {
    const data = modTool(meta, id).validator.parse(args) as Record<string, unknown>
    for (const p of spec.inputs) {
      const v = data[p.key]
      if (v === undefined) continue
      if (p.type === 'image') {
        const a = shared(String(v), 'image')
        const src: Vertex = {
          id: crypto.randomUUID(),
          mod: 'image',
          asset: { id: a.id, name: a.name },
          x: -320,
          y: 0,
          values: {},
          outputs: {}
        }
        g.nodes.push(src)
        g.links.push({ from: src.id, out: 'image', to: n.id, input: p.key })
      } else if (p.type === 'tensor') feeds.set(n.id + ':' + p.key, tensor.parse(v))
      else if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') n.values[p.key] = v
    }
  }
  return { graph: blueprint.parse(g), feeds }
}
export const hostTools: Tool[] = [
  {
    name: 'studio_status',
    description: 'NCNN Studio 组件协议 v' + componentVersion + '。查看已加载播放集和可用工具。',
    inputSchema: schema(empty)
  },
  {
    name: 'studio_assets',
    description: '列出用户明确共享的素材引用，不提供磁盘路径。',
    inputSchema: schema(empty)
  },
  {
    name: 'studio_task',
    description: '按 taskId 查询本次服务提交的任务、进度和结果。',
    inputSchema: schema(taskArg)
  },
  { name: 'studio_cancel', description: '按 taskId 取消本次服务提交的任务。', inputSchema: schema(taskArg) }
]
