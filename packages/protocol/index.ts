import { z } from 'zod'
import { blueprintPorts } from './blueprint'
import { h3Request, type H3Request } from './h3'

export const id = z
  .string()
  .refine((s) => !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s), '请避开设备保留名')
  .regex(/^[a-z][a-z0-9_-]*(?:\.[a-z0-9_-]+)*$/)
  .max(90)
export const version = z.string().regex(/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/)
export const field = z
  .object({
    key: id,
    label: z.string().min(1).max(60),
    description: z.string().max(300).optional(),
    type: z.enum(['text', 'number', 'slider', 'select', 'checkbox']),
    options: z.array(z.string().max(50)).min(1).max(100).optional(),
    min: z.number().optional(),
    max: z.number().optional(),
    step: z.number().positive().optional(),
    value: z.union([z.number(), z.string().max(500), z.boolean()]).optional()
  })
  .strict()
  .refine((f) => f.type !== 'select' || !!f.options, '下拉框缺少 options')
// Decimal strings survive JSON, SQLite and the JS boundary without numeric rounding.
export const workshopNumber = z
  .string()
  .regex(/^[1-9][0-9]{0,19}$/)
  .refine((s) => (s.length === 20 ? s <= '18446744073709551615' : s.length < 20), 'ID 超出 uint64')
export const maxPlaysetItems = 128
export const playset = z
  .object({
    id: z.string().uuid(),
    name: z.string().trim().min(1).max(60),
    items: z.array(z.object({ id: workshopNumber, enabled: z.boolean() }).strict()).max(maxPlaysetItems)
  })
  .strict()
  .refine((p) => new Set(p.items.map((m) => m.id)).size === p.items.length, '同一播放集不能重复添加同一作品')
export type Playset = z.infer<typeof playset>
const frame = z.array(z.string().regex(/^[.0-7]{24}$/)).length(24)
export const companion = z
  .object({
    idle: frame,
    blink: frame,
    happy: frame,
    greetings: z.array(z.string().min(1).max(48)).min(1).max(12)
  })
  .strict()
export type Companion = z.infer<typeof companion>
export const manifest = z
  .object({
    id,
    name: z.string().trim().min(1).max(60),
    version,
    author: z.string().max(80),
    sdkVersion: z.literal(1),
    workshopId: workshopNumber.optional(),
    requires: z.array(workshopNumber).max(32).optional(),
    conflicts: z.array(workshopNumber).max(32).optional(),
    resources: z.record(id, z.union([z.string().max(4096), z.number(), z.boolean()])).optional(),
    slots: z.record(id, z.union([id, workshopNumber])).optional(),
    description: z.string().max(500).default(''),
    license: z.string().max(100).default(''),
    mode: z.enum(['chat', 'window', 'workspace']),
    permissions: z.array(z.enum(['inference', 'image', 'audio', 'storage'])).max(4),
    models: z
      .array(z.union([id, workshopNumber]))
      .max(32)
      .refine((list) => new Set(list).size === list.length, '不能重复声明同一模型')
      .default([]),
    fields: z
      .array(field)
      .max(20)
      .refine((list) => new Set(list.map((f) => f.key)).size === list.length, '参数名称重复')
      .default([]),
    placeholder: z.string().max(120).optional(),
    blueprint: blueprintPorts.optional(),
    companion: companion.optional()
  })
  .strict()
  .refine((m) => !m.companion || m.mode === 'window', '桌宠需要 window 模式')
export type Manifest = z.infer<typeof manifest>
export type Device = { backend: number; index: number; name: string; check?: string }
export type Environment = { id: string; name: string; root: string; devices: Device[]; version: string }
export type Model = {
  workshopId?: string
  cloud?: boolean
  directory?: string
  id: string
  name: string
  hash: string
  bytes: number
  inputs: string[]
  outputs: string[]
  date: number
}
export type Extension = {
  workshopId?: string
  meta: Manifest
  hash: string
  enabled: boolean
  current: boolean
  date: number
}
export type Session = { id: string; title: string; app: string; updated: number }
export type BlueprintClip = {
  id: string
  node: string
  label: string
  h3: H3Request
  video?: string
  videoFolder?: string
  report?: string
  started?: number
}
export type Entry = {
  blueprint?: {
    id: string
    revision?: string
    current?: string
    done: string[]
    total: number
    clips?: BlueprintClip[]
  }
  h3?: H3Request
  video?: string
  // Assigned only by the host when an H3 job is queued. Omitted for portable, library-relative output.
  videoFolder?: string
  layers?: { name: string; text: string; node?: string; port?: string; type?: string }[]
  id: string
  session: string
  prompt: string
  status: string
  app: string
  date: number
  text: string
  ms?: number
  info: string
  image?: string
  source?: string
  rank: number
  boxes?: { x: number; y: number; w: number; h: number; label: string }[]
}
export type State = {
  playsets: Playset[]
  loadedSet: Playset
  playsetWarning?: string
  apps: Extension[]
  models: Model[]
  envs: Environment[]
  sessions: Session[]
  entries: Entry[]
  settings: Settings
  modelDir: string
  h3OutputDir?: string
  root: string
  version: string
}
export type Settings = {
  theme: 'system' | 'light' | 'dark'
  env: string
  device: number
  precision: number
  model: string
  idle: number
}
export const preferences = z.object({
  theme: z.enum(['system', 'light', 'dark']),
  env: z.string(),
  device: z.number().int().min(0).max(95),
  precision: z.number().int().min(0).max(2),
  model: z.string(),
  idle: z.number().int().min(0).max(3600)
})
export const project = z.object({ manifest: z.string().max(16384), code: z.string().max(262144) })
export type Project = z.infer<typeof project>
export const request = z
  .object({
    session: z.string().uuid(),
    app: z.string().max(90),
    prompt: z.string().max(1048576),
    h3: h3Request.optional(),
    audio: z
      .instanceof(Float32Array)
      .refine((x) => x.length > 0 && x.length <= 16000 * 300)
      .optional(),
    image: z
      .string()
      .max(24 << 20)
      .optional(),
    fields: z.record(z.string().max(90), z.union([z.string().max(5000), z.number(), z.boolean()])),
    input: z.string().max(240),
    output: z.string().max(240),
    shape: z.string().max(80),
    draft: project.optional()
  })
  .strict()
export type Request = z.infer<typeof request>
export type API = {
  state: () => Promise<State>
  perform: (op: string, payload?: unknown) => Promise<unknown>
  changed: (fn: () => void) => () => void
  log: (fn: (s: string) => void) => () => void
}
export const backends = ['CPU', 'CUDA', 'Vulkan']
export const precisions = ['FP32', 'FP16 存储', 'BF16 存储']
export const permissionNames = {
  inference: '模型推理',
  image: '读取所选图片或视频帧',
  audio: '读取所选音频',
  storage: '应用独立存储'
}
export const taskActive = (status: string) => ['等待中', '运行中'].includes(status)
export const draft: Project = {
  manifest: JSON.stringify(
    {
      id: 'local.my-app',
      name: '我的应用',
      version: '1.0.0',
      author: 'Local',
      license: '',
      sdkVersion: 1,
      mode: 'chat',
      permissions: [],
      fields: []
    },
    null,
    2
  ),
  code: '// Studio SDK 1 · 输入与结果仅保存在本机\nexport default async function run(ctx: StudioInput, studio: Studio) {\n  return { text: ctx.prompt }\n}\n'
}
