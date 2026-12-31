import { z } from 'zod'
export const sets = ['text', 'image', 'reference', 'full'] as const
export const setNames = { text: '文生视频', image: '关键帧视频', reference: '多模态参考', full: '完整模型' }
export const transferRequest = z
  .object({
    id: z.string().regex(/^[1-9]\d{0,19}$/),
    source: z.enum(['modelscope', 'huggingface', 'local']),
    set: z.enum(sets)
  })
  .strict()
export type TransferRequest = z.infer<typeof transferRequest>
export type ModelSummary = {
  id: string
  directory: string
  official: boolean
  bytes: number
  files: number
  free: number
  sets: {
    key: (typeof sets)[number]
    count: number
    present: number
    bytes: number
    missing: number
    conflict?: string
  }[]
  job?: { file: string; done: number; total: number; phase: string; busy: boolean; error?: string }
}
