import { z } from 'zod'
export const h3Id = 'studio.h3'
// The signed-off H3 workspace imports this exact key from its host, independent of disk layout.
export const h3VideoPeer = '../../apps/desktop/src/renderer/video-kit'
export const fileTypes = z.enum(['models', 'lora', 'image', 'audio', 'video'])
export type FileType = z.infer<typeof fileTypes>
export type Asset = { id: string; kind: FileType; name: string; path: string }
const int = (min: number, max: number) => z.number().int().min(min).max(max)
const edge = int(32, 4096).multipleOf(32)
const uuid = z.string().uuid()
const ref = z.object({ id: uuid, kind: z.enum(['image', 'audio', 'video']) }).strict()
export const h3Settings = z
  .object({
    mode: z.enum(['t2va', 'fl2va', 'ref2va']),
    width: edge,
    height: edge,
    frames: int(1, 345),
    steps: z.union([z.literal(0), int(2, 1000)]),
    seed: z
      .string()
      .regex(/^(0|[1-9]\d{0,19})$/)
      .refine((s) => s.length < 20 || s <= '18446744073709551615'),
    format: z.enum(['webm', 'mkv']),
    gpu: int(-1, 63),
    rough: int(0, 3),
    ram: int(0, 1048576),
    vram: int(0, 1048576),
    kv: int(1, 1048576),
    models: uuid.or(z.literal('')),
    loras: z
      .array(z.object({ id: uuid, scale: z.number().min(-100).max(100), enabled: z.boolean() }).strict())
      .max(32),
    refs: z.array(ref).max(32),
    lastOnly: z.boolean(),
    imageEdge: int(32, 4096),
    videoEdge: int(32, 768)
  })
  .strict()
export type H3Settings = z.infer<typeof h3Settings>
export const h3Request = z.object({ settings: h3Settings, estimate: z.boolean() }).strict()
export type H3Request = z.infer<typeof h3Request>
export const h3Defaults: H3Settings = {
  mode: 't2va',
  width: 832,
  height: 480,
  frames: 124,
  steps: 0,
  seed: '42',
  format: 'webm',
  gpu: -1,
  rough: 0,
  ram: 0,
  vram: 0,
  kv: 6144,
  models: '',
  loras: [],
  refs: [],
  lastOnly: false,
  imageEdge: 2048,
  videoEdge: 768
}
export type H3Library = { ready: boolean; assets: Asset[]; settings: H3Settings }
export type Meters = {
  cpu?: number
  gpu?: number
  gpuName?: string
  gpuMemory?: number
  gpuTotal?: number
  memory: number
  total: number
  disk: number
  capacity: number
  read?: number
  write?: number
  drive: string
}
export const alignFrames = (n: number) => Math.max(1, Math.ceil((n - 5) / 17)) * 17 + 5
export function outputFrames(s: H3Settings) {
  const segments = s.mode === 'fl2va' ? Math.max(1, s.refs.filter((x) => x.kind === 'image').length - 1) : 1
  return (alignFrames(s.frames) - 1) * segments + 1
}
export function buildH3Args(s: H3Settings, prompt: string, assets: Asset[], out: string, estimate: boolean) {
  function pick(id: string, kind: FileType) {
    const item = assets.find((a) => a.id === id && a.kind === kind)
    if (!item) throw Error(kind === 'models' ? '请选择 H3 权重目录' : '素材已失效，请重新选择')
    return item.path
  }
  if (!prompt.trim() || prompt.length > 8000 || prompt.includes('\0'))
    throw Error('提示词需要 1 至 8000 个字符')
  const args = [
    '-m',
    pick(s.models, 'models'),
    '-t',
    s.mode,
    '-p',
    prompt,
    '-s',
    s.width + ',' + s.height,
    '-r',
    s.seed,
    '-g',
    String(s.gpu),
    '--rough-mode',
    String(s.rough),
    '--ram-budget',
    String(s.ram),
    '--vram-budget',
    String(s.vram),
    '--kv-cache-mib',
    String(s.kv),
    '-o',
    out
  ]
  if (s.steps) args.push('-l', String(s.steps))
  if (estimate) args.push('--estimate-memory')
  const counts = { image: 0, audio: 0, video: 0 }
  for (const ref of s.refs) counts[ref.kind]++
  if (s.mode === 't2va' && s.refs.length) throw Error('文生视频不接受参考素材')
  if (s.mode !== 't2va' && !s.refs.length) throw Error('请添加参考素材')
  if (s.mode === 'ref2va') {
    if (counts.image > 9 || counts.audio > 3 || counts.video > 3)
      throw Error('最多 9 张图、3 段视频和 3 段音频')
    args.push(
      '--reference-short-edge',
      String(s.imageEdge),
      '--reference-video-short-edge',
      String(s.videoEdge)
    )
  }
  if (s.mode === 'fl2va' && (counts.video || counts.audio > 1)) throw Error('关键帧模式仅支持图片和一段音频')
  for (const ref of s.refs) {
    const flag =
      ref.kind === 'image'
        ? s.mode === 'fl2va' && s.lastOnly && counts.image === 1
          ? '--last-image'
          : '-i'
        : '--reference-' + ref.kind
    args.push(flag, pick(ref.id, ref.kind))
  }
  const segments = s.mode === 'fl2va' ? Math.max(1, counts.image - 1) : 1
  for (let i = 0; i < segments; i++) args.push('-f', String(s.frames))
  let pi = false
  for (const l of s.loras) {
    if (!l.enabled) continue
    const file = pick(l.id, 'lora')
    const preset = /[\\/]pi_h3_([24])step_adapter[\\/]diffusion_pytorch_model\.safetensors$/i.exec(file)
    if (preset) {
      if (pi) throw Error('请只启用一个 π-H3 采样预设')
      if (s.mode === 'ref2va') throw Error('多模态参考请先停用 π-H3，或切换为文生视频或关键帧')
      if (l.scale !== 1 || (s.steps && s.steps !== Number(preset[1]) + 1))
        throw Error('π-H3 的强度须为 1，建议将采样点设为 0（自动）')
      pi = true
    }
    args.push('--lora', file, '--lora-scale', String(l.scale))
  }
  if (args.join(' ').length > 29000) throw Error('命令过长，请减少素材或缩短文件路径')
  return args
}
