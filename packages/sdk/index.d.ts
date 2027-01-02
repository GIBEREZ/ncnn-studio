// Copyright 2026 GIBEREZ
// SPDX-License-Identifier: BSD-3-Clause

// NCNN Studio 1.0 — global types for the offline editor.
// Optional manifest.blueprint inputs and outputs. A tensor or image travels
// as an opaque handle, scoped to this run and explicitly wired nodes.
interface StudioPort {
  key: string
  label: string
  description?: string
  type: 'text' | 'number' | 'boolean' | 'tensor' | 'image'
  required?: boolean
}
// Optional manifest.companion, only for mode "window". Each pose has 24 rows of 24 pixels.
interface StudioCompanion {
  idle: string[]
  blink: string[]
  happy: string[]
  greetings: string[]
}
interface StudioBlueprint {
  inputs?: StudioPort[]
  outputs?: StudioPort[]
}
type StudioValues = Record<string, string | number | boolean>
interface StudioInput {
  inputs?: StudioValues
  playset?: {
    id: string
    order: string[]
    resources: Record<string, string | number | boolean>
    providers: Record<string, string>
    slots: Record<string, string>
    results: Record<string, { text?: string; tensor?: string }>
  }
  prompt: string
  audio?: { sampleRate: 16000; samples: number; handle: string }
  fields: Record<string, string | number | boolean>
  image?: { width: number; height: number }
  history: { prompt: string; text: string }[]
  model: string
}
interface StudioTensor {
  shape: number[]
  data: number[]
}
interface StudioImage {
  image: true
  width?: number
  height?: number
  color?: 'rgb' | 'bgr' | 'gray'
  scale?: number
  mean?: number[]
}
interface StudioOutput {
  name: string
  shape: number[]
  handle: string
  data?: number[]
}
interface Studio {
  infer(args: {
    slot?: string
    model?: string
    inputs: Record<string, StudioTensor | StudioImage | { handle: string }>
    outputs?: string[]
  }): Promise<StudioOutput[]>
  read(handle: string, offset?: number, count?: number): Promise<number[]>
  progress(text: string): Promise<void>
  get(key: string): Promise<string | null>
  set(key: string, value: string): Promise<void>
}
interface StudioResult {
  outputs?: StudioValues
  tensor?: string
  text?: string
  image?: string
  scale?: number
  boxes?: { x: number; y: number; w: number; h: number; label: string }[]
}

// Optional export function activate(ctx: StudioActivation) runs once on playset launch.
type StudioActivation = Omit<NonNullable<StudioInput['playset']>, 'results'>
