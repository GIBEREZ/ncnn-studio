import { app, nativeImage, utilityProcess } from 'electron'
import { resolveSet, findModel, playsetTarget } from '../../protocol/playsets'
import { verifyPackage } from './content'
import { checkH3, executeH3, h3Library, outputFile, type GraphMedia } from './h3'
import { h3Hash, needsProject } from './projects'
import { h3Settings } from '../../protocol/h3'
import { existsSync } from 'node:fs'
import {
  isMedia,
  component,
  checkPin,
  mergedRefs,
  planGraph,
  type Graph,
  type TensorFeeds,
  type BlueprintPlan
} from '../../protocol/blueprint'
import { runGraph, type NodeInput } from './blueprint-run'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { z } from 'zod'
import {
  backends,
  manifest,
  precisions,
  type Entry,
  type Request,
  type Settings,
  type Environment
} from '../../protocol'
import { Engines, engineDir, type Input } from './runtime'
import { Store, type Installed } from './store'

export function compile(code: string) {
  const ts: typeof import('typescript') = createRequire(__filename)(
    app.isPackaged ? join(engineDir(), 'typescript.cjs') : 'typescript'
  )
  const r = ts.transpileModule(code, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
  })
  if (r.diagnostics?.length) throw Error(ts.flattenDiagnosticMessageText(r.diagnostics[0].messageText, '\n'))
  return r.outputText
}

function guest(
  code: string,
  ctx: object,
  invoke: (op: string, args: unknown[]) => Promise<unknown>,
  signal: AbortSignal
) {
  return new Promise<unknown>((ok, fail) => {
    signal.throwIfAborted()
    const child = utilityProcess.fork(join(__dirname, 'sandbox.js'), [], {
      serviceName: 'Studio App',
      stdio: 'pipe'
    })
    const timeout = setTimeout(() => finish(Error('应用执行超时')), 300000)
    let closed = false,
      busy = false,
      log = ''
    const cancel = () => finish(Error('已取消'))
    function finish(error?: Error, value?: unknown) {
      if (closed) return
      closed = true
      clearTimeout(timeout)
      signal.removeEventListener('abort', cancel)
      child.kill()
      if (error) fail(error)
      else ok(value)
    }
    signal.addEventListener('abort', cancel, { once: true })
    child.stderr?.on('data', (d) => {
      log = (log + String(d)).slice(-700)
    })
    child.once('exit', (code) => finish(Error('应用进程退出 ' + code + ' ' + log)))
    child.on('message', async (msg) => {
      if (closed) return
      try {
        if (busy) throw Error('重复调用')
        if (msg.error) throw Error(String(msg.error))
        if (!msg.request) return finish(undefined, msg.value)
        busy = true
        const result = await invoke(msg.request.op, msg.request.args)
        busy = false
        if (!closed) child.postMessage(result ?? null)
      } catch (e) {
        finish(Error(String(e)))
      }
    })
    child.postMessage({ code, ctx })
  })
}
// Startup hooks run in a fresh guest with read-only playback metadata, no I/O.
export async function activateMod(mod: Installed, ctx: object, signal: AbortSignal) {
  const code =
    compile(mod.code) +
    `
 if(typeof exports.default!=="function")throw Error("缺少默认运行函数");
 const hook=exports.activate;
 exports.default=async ctx=>{if(hook)await hook(ctx);return {text:"ready"}};
 `
  try {
    await guest(
      code,
      ctx,
      async () => {
        throw Error('启动检查不可调用 SDK')
      },
      signal
    )
  } catch (e) {
    throw Error(mod.meta.name + ' 启动失败 · ' + String(e))
  }
}
const dim = z.number().int().min(1).max(33554432)
const tensor = z.object({ shape: z.array(dim).min(1).max(4), data: z.array(z.number()).max(262144) })
const bitmap = z.object({
  image: z.literal(true),
  width: dim.optional(),
  height: dim.optional(),
  color: z.enum(['rgb', 'bgr', 'gray']).default('rgb'),
  mean: z.array(z.number()).max(3).default([]),
  scale: z.number().default(1 / 255)
})
const inferArgs = z.object({
  slot: z.string().max(90).optional(),
  model: z.string().max(100).optional(),
  inputs: z.record(
    z.string().max(240),
    z.union([tensor, bitmap, z.object({ handle: z.string().uuid().or(z.literal('audio')) })])
  ),
  outputs: z.array(z.string().max(240)).min(1).max(32).default([''])
})
const response = z.object({
  tensor: z.string().uuid().optional(),
  text: z.string().max(262144).optional(),
  image: z.string().uuid().optional(),
  scale: z.number().default(255),
  boxes: z
    .array(
      z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number(), label: z.string().max(120) })
    )
    .max(512)
    .optional()
})

function toPixels(image: Electron.NativeImage, opt: z.infer<typeof bitmap>) {
  const width = opt.width ?? image.getSize().width,
    height = opt.height ?? image.getSize().height
  if (width * height > 8192 * 1024) throw Error('图片超过 8M 像素，请设置较小的推理尺寸')
  const raw = image.resize({ width, height, quality: 'best' }).toBitmap()
  const plane = width * height,
    c = opt.color === 'gray' ? 1 : 3
  const values = new Float32Array(c * plane)
  for (let i = 0; i < plane; i++)
    for (let q = 0; q < c; q++) {
      const v =
        c === 1
          ? raw[4 * i + 2] * 0.299 + raw[4 * i + 1] * 0.587 + raw[4 * i] * 0.114
          : raw[4 * i + (opt.color === 'rgb' ? 2 - q : q)]
      values[q * plane + i] = (v - (opt.mean[q] || 0)) * opt.scale
    }
  return { shape: [width, height, c], values }
}
function toImage(t: Input, scale: number) {
  const [width, height = 1, c = 1] = t.shape
  if (t.shape.length > 3 || ![1, 3].includes(c) || width * height > 16 << 20)
    throw Error('图片结果要求 [宽,高,1/3]')
  const plane = width * height,
    pixels = Buffer.alloc(plane * 4)
  for (let i = 0; i < plane; i++) {
    for (let q = 0; q < 3; q++)
      pixels[i * 4 + q] = Math.max(
        0,
        Math.min(255, Math.round(t.values[i + plane * (c === 1 ? 0 : 2 - q)] * scale))
      )
    pixels[4 * i + 3] = 255
  }
  return nativeImage.createFromBitmap(pixels, { width, height }).toPNG()
}
type Job = {
  task: Entry
  data: Request
  extension?: Installed
  plan?: ReturnType<typeof resolveSet<Installed>>
  graph?: BlueprintPlan<Installed>
  env: Environment
  options: Settings
  controller: AbortController
  slot: string
}
export class Tasks {
  private waiting: Job[] = []
  private running = new Map<string, Job>()
  private closing = false
  constructor(
    private db: Store,
    private engines: Engines,
    private notify: () => void,
    private say?: (item: Installed, text: string) => void
  ) {}
  get active() {
    return this.waiting.length + this.running.size
  }
  runBlueprint(graph: Graph, image?: string, agent?: { feeds: TensorFeeds; active: string[] }) {
    const plan = planGraph(graph, this.db.list('apps'), this.db.list('models'), agent?.feeds, agent?.active)
    const videoSteps = plan.steps.filter((s) => s.spec.h3)
    if (videoSteps.some((s) => s.mod?.hash !== h3Hash)) throw Error(needsProject)
    const media = plan.steps.filter((s) => isMedia(s.node.mod))
    const legacy = media.filter((s) => s.node.mod === 'image' && !s.node.asset)
    if (legacy.length > 1 || Boolean(legacy.length) !== Boolean(image))
      throw Error('请分别为图片输入组件选择图片')
    for (const { node, spec } of media) {
      if (node.mod === 'image' && !node.asset && image) continue
      const a = node.asset && this.db.get('h3Assets', node.asset.id)
      if (!a || a.kind !== node.mod || !existsSync(a.path)) throw Error(spec.name + ' · 请选择可用的素材文件')
    }
    if (videoSteps.length) {
      const defaults = h3Library(this.db).settings
      for (const { node, spec } of videoSteps) {
        const cfg = h3Settings.parse(node.h3 ?? defaults)
        if (!cfg.models) cfg.models = defaults.models
        if (!cfg.models) throw Error(spec.name + ' · 请先选择模型权重')
        node.h3 = cfg
      }
    }
    const first = videoSteps[0]?.node
    const data: Request = {
      session: randomUUID(),
      app: '',
      prompt: graph.name,
      input: '',
      output: '',
      shape: '',
      fields: {},
      image,
      h3: first?.h3 ? { settings: first.h3, estimate: first.values.estimate === true } : undefined
    }
    return this.enqueue(data, plan)
  }
  enqueue(data: Request, graph?: BlueprintPlan<Installed>) {
    if (this.active >= 32) throw Error('任务队列已满')
    const options = this.db.settings,
      env = this.db.get('envs', options.env)
    const device = env?.devices[options.device]
    if (!env || !device || device.check) throw Error('请先选择通过自检的推理环境')
    let extension = this.db.list('apps').find((a) => a.current && a.enabled && a.meta.id === data.app)
    if (data.draft)
      extension = {
        meta: manifest.parse(JSON.parse(data.draft.manifest)),
        code: data.draft.code,
        date: Date.now(),
        enabled: true,
        current: true,
        hash: 'preview'
      }
    const selected = data.app.startsWith('@') ? this.db.loadedSet : undefined
    if (selected && data.app !== playsetTarget(selected)) throw Error('请先加载该播放集')
    const plan = selected ? resolveSet(selected, this.db.list('apps'), this.db.list('models')) : undefined
    if (plan?.issues.length) throw Error(plan.issues.join('；'))
    if (plan) {
      if (data.draft) throw Error('草稿不能混合播放集')
      extension = plan.mods[0]
      if (plan.slots.default) options.model = plan.slots.default
    }
    if (data.app && !extension && !plan) throw Error('应用未安装或已停用')
    const a = extension ? plan?.meta || extension.meta : undefined
    if (!graph && !a && !options.model) throw Error('请先导入并选择模型')
    if (data.audio && a && !a.permissions.includes('audio')) throw Error('应用未声明音频权限')
    if (data.image && a && !a.permissions.includes('image')) throw Error('应用未声明图片权限')
    if (a?.models.some((m) => !findModel(this.db.list('models'), m)))
      throw Error('请先导入所需模型 ' + a.models.join(', '))
    const wantsH3 = (graph?.steps.map((step) => step.mod) ?? plan?.mods ?? [extension]).some(
      (item) => item?.hash === h3Hash
    )
    if (wantsH3 !== Boolean(data.h3)) throw Error('H3 参数必须由原版 H3 工作区提交')
    if (data.h3 && !graph) checkH3(this.db, data.h3)
    const id = randomUUID()
    const clips = graph?.steps
      .filter((s) => s.spec.h3)
      .map(({ node, spec }, i) => {
        const h3 = { settings: node.h3!, estimate: node.values.estimate === true }
        const output = node.destination
          ? this.db.get('folders', 'video-' + node.destination)
          : this.db.h3OutputDir
        if (node.destination && !output && !h3.estimate) throw Error(spec.name + ' · 请重新选择输出文件夹')
        return {
          node: node.id,
          id: i === 0 ? id : randomUUID(),
          label: spec.name + ' · ' + (graph.graph.nodes.indexOf(node) + 1),
          h3,
          videoFolder: h3.estimate ? undefined : output
        }
      })
    const task: Entry = {
      h3: data.h3,
      videoFolder: clips?.length
        ? clips[0].videoFolder
        : data.h3 && !data.h3.estimate
          ? this.db.h3OutputDir
          : undefined,
      id,
      session: data.session,
      prompt: data.prompt.slice(0, data.h3 ? 8000 : 4096),
      status: '等待中',
      app: graph ? '蓝图 · ' + graph.graph.name : a?.name || '模型推理',
      blueprint: graph
        ? {
            id: graph.graph.id,
            revision: graph.graph.revision,
            done: [],
            total: graph.steps.length,
            clips: clips?.length ? clips : undefined
          }
        : undefined,
      text: '',
      date: Date.now(),
      rank: 0,
      info:
        clips && clips.length > 1
          ? 'H3 · ' + clips.length + ' 个视频节点'
          : data.h3
            ? 'H3 · Vulkan ' +
              (data.h3.settings.gpu < 0 ? '自动' : data.h3.settings.gpu) +
              (data.h3.estimate ? ' · 预估' : '')
            : [env.name, backends[device.backend], precisions[options.precision]].join(' · ')
    }
    const old = this.db.get('sessions', data.session)
    if (old && old.app !== (data.draft ? '' : data.app)) throw Error('请先新建会话')
    if (!graph)
      this.db.set('sessions', data.session, {
        id: data.session,
        title: old?.title || data.prompt.trim().slice(0, 28) || task.app,
        app: data.draft ? '' : data.app,
        updated: task.date
      })
    this.waiting.push({
      task,
      data,
      extension,
      plan,
      graph,
      env,
      options,
      controller: new AbortController(),
      slot: data.h3 ? 'h3' : device.backend ? 'gpu:' + device.index : 'cpu'
    })
    this.save(task)
    this.tick()
    return task.id
  }
  private save(e: Entry) {
    if (!this.closing) {
      this.db.set('entries', e.id, e)
      this.notify()
    }
  }
  cancel(id: string) {
    const job = this.waiting.find((j) => j.task.id === id)
    if (job) {
      this.waiting = this.waiting.filter((j) => j !== job)
      job.task.status = '已取消'
      this.save(job.task)
    } else this.running.get(id)?.controller.abort()
  }
  prioritize(id: string) {
    const j = this.waiting.find((x) => x.task.id === id)
    if (j) {
      j.task.rank = 1
      this.waiting = [j, ...this.waiting.filter((x) => x !== j)]
      this.save(j.task)
    }
  }
  shutdown() {
    this.closing = true
    for (const j of this.running.values()) j.controller.abort()
    this.engines.close()
  }
  private tick() {
    if (this.closing) return
    const job = this.waiting.find(
      (a) =>
        ![...this.running.values()].some(
          (b) => a.slot === 'h3' || b.slot === 'h3' || a.slot === b.slot || a.task.session === b.task.session
        )
    )
    if (!job) return
    this.waiting = this.waiting.filter((x) => x !== job)
    this.running.set(job.task.id, job)
    const { task, controller } = job
    task.status = '运行中'
    this.save(task)
    const started = Date.now()
    void this.execute(job)
      .then(
        () => {
          task.status = '已完成'
        },
        (err) => {
          task.status = controller.signal.aborted ? '已取消' : '失败'
          task.text = controller.signal.aborted
            ? ''
            : String(err)
                .replace(/^(Error: )+/, '')
                .replace(/^interrupted$/, '脚本执行超过时间限制')
                .slice(0, 2400)
          controller.abort()
        }
      )
      .finally(() => {
        task.ms = Date.now() - started
        this.running.delete(task.id)
        this.save(task)
        this.tick()
      })
    this.tick()
  }

  private async execute(job: Job) {
    const {
      task,
      options,
      env,
      data,
      plan,
      graph,
      controller: { signal }
    } = job
    let extension = job.extension
    const device = env.devices[options.device]
    let source = data.image ? nativeImage.createFromDataURL(data.image) : undefined
    if (source) {
      if (source.isEmpty() || source.getSize().width * source.getSize().height > 16 << 20)
        throw Error('无效图片或尺寸超过限制')
      task.source = task.id + '-in.png'
      await writeFile(join(this.db.root, 'outputs', task.source), source.toPNG())
    }
    const tensors = new Map<string, Input>()
    let used = 0
    let allowed: Set<string> | undefined
    function lookup(h: string) {
      if (allowed && !allowed.has(h)) throw Error('张量未连接到此组件')
      const t = tensors.get(h)
      if (!t) throw Error('无效的张量引用')
      return t
    }
    const infer = async (raw: unknown) => {
      signal.throwIfAborted()
      const params = inferArgs.parse(raw)
      const models = this.db.list('models')
      const slot = params.slot ? plan?.slots[params.slot] || extension?.meta.slots?.[params.slot] : undefined
      if (params.slot && !slot) throw Error('找不到模型槽位 ' + params.slot)
      const model = findModel(models, slot || params.model || options.model)
      if (!model) throw Error('请选择有效的 NCNN 模型')
      if (
        extension &&
        model.id !== options.model &&
        !extension.meta.models.some((n) => findModel(models, n)?.id === model.id) &&
        !(params.slot && plan?.slots[params.slot] === model.id)
      )
        throw Error('模型未授权')
      const parts = Object.entries(params.inputs)
      if (!parts.length || parts.length > 32) throw Error('输入数量应在 1–32 之间')
      let bytes = 0
      const inputs: Input[] = parts.map(([name, t]) => {
        let blob: Omit<Input, 'name'>
        if ('image' in t) {
          if (extension && !extension.meta.permissions.includes('image')) throw Error('Mod 未获得图片权限')
          if (!source) throw Error('请添加一张图片或选择视频帧')
          blob = toPixels(source, t)
        } else if ('handle' in t) blob = lookup(t.handle)
        else {
          if (t.data.length !== t.shape.reduce((a, b) => a * b, 1)) throw Error('输入元素数与形状不符')
          blob = { shape: t.shape, values: new Float32Array(t.data) }
        }
        bytes += blob.values.byteLength
        if (bytes > 128 << 20) throw Error('输入超出内存上限')
        return { ...blob, name }
      })
      if (
        inputs.some(
          (t) =>
            !t.shape.every((n) => Number.isInteger(n) && n > 0) ||
            t.shape.reduce((n, x) => n * x, 1) !== t.values.length
        )
      )
        throw Error('音频形状不匹配')
      const base = this.db.modelPath(model)
      const result = await this.engines.execute(
        env,
        {
          backend: device.backend,
          device: device.index,
          precision: options.precision,
          param: base + '.param',
          bin: base + '.bin'
        },
        inputs,
        params.outputs,
        signal,
        options.idle
      )
      used += result.bytes.length
      if (used > 192 << 20) throw Error('张量缓存超过上限')
      task.info =
        env.name +
        ' · ' +
        backends[device.backend] +
        ' · ' +
        precisions[options.precision] +
        ' · ' +
        model.name +
        ' · ' +
        result.ms.toFixed(2) +
        ' ms' +
        (result.cached ? ' · 缓存' : '')
      return result.outputs.map((o) => {
        const values = new Float32Array(result.bytes.buffer, result.bytes.byteOffset + o.offset, o.length)
        const handle = randomUUID()
        tensors.set(handle, { name: o.name, shape: o.shape, values })
        allowed?.add(handle)
        return {
          handle,
          name: o.name,
          shape: o.shape,
          data: o.length <= 2048 ? Array.from(values) : undefined
        }
      })
    }
    let answer: unknown
    const results: Record<string, { text?: string; tensor?: string }> = Object.create(null)
    const invoke = async (mod: Installed, input?: NodeInput) => {
      if (input) {
        allowed = input.handles
        source = input.image
          ? nativeImage.createFromBuffer(toImage(lookup(String(input.image.value)), input.image.scale ?? 255))
          : undefined
      }
      signal.throwIfAborted()
      extension = mod
      if (!data.draft) await verifyPackage(this.db.modelDir, mod)
      const { meta } = mod
      if (plan) {
        task.text = '正在运行 ' + meta.name
        this.save(task)
      }
      const history = input
        ? []
        : this.db
            .list('entries')
            .filter((e) => e.session === task.session && e.status === '已完成')
            .slice(0, 12)
            .reverse()
            .map((e) => ({ prompt: e.prompt, text: e.text.slice(0, 6000) }))
      const audio =
        data.audio && meta.permissions.includes('audio')
          ? { sampleRate: 16000, samples: data.audio.length, handle: randomUUID() }
          : undefined
      if (data.audio && audio)
        tensors.set(audio.handle, { name: 'audio', shape: [audio.samples], values: data.audio })
      const controls: Request['fields'] = Object.create(null)
      if (!input && meta.blueprint) {
        for (const pin of component(meta).inputs) {
          if (pin.type === 'tensor' || isMedia(pin.type)) continue
          const value = pin.key === 'prompt' ? data.prompt : data.fields[pin.key]
          checkPin(pin, value)
          if (value !== undefined) controls[pin.key] = value
        }
      }
      const ctx = {
        audio,
        inputs: input?.values ?? (meta.blueprint ? controls : undefined),
        prompt: input ? String(input.values.prompt ?? '') : data.prompt,
        fields: input?.values ?? data.fields,
        image: meta.permissions.includes('image') ? source?.getSize() : undefined,
        playset: plan
          ? {
              id: data.app.slice(1),
              order: plan.order,
              resources: plan.resources,
              providers: plan.providers,
              slots: plan.slots,
              results
            }
          : undefined,
        history,
        model: options.model
      }
      const call = async (op: string, args: unknown[]) => {
        signal.throwIfAborted()
        if (op === 'progress') {
          task.text = z.string().max(240).parse(args[0])
          this.save(task)
          return
        }
        if (op === 'infer' && meta.permissions.includes('inference')) return infer(args[0])
        if (op === 'read') {
          const t = lookup(z.string().uuid().parse(args[0]))
          const offset = z.number().int().nonnegative().parse(args[1]),
            count = z.number().int().positive().max(65536).parse(args[2])
          return Array.from(t.values.subarray(offset, offset + count))
        }
        if ((op === 'get' || op === 'set') && meta.permissions.includes('storage')) {
          const key = (data.draft ? 'preview:' : '') + meta.id + ':' + z.string().max(80).parse(args[0])
          if (op === 'get') return this.db.get('storage', key) ?? null
          this.db.set('storage', key, z.string().max(8192).parse(args[1]))
          return
        }
        throw Error('未授权的 SDK 调用 ' + op)
      }
      if (mod.hash === h3Hash && ctx.playset) {
        const resources = ctx.playset.resources
        const sourceId = String(resources['h3.prompt-source'] ?? '')
        const prompt = sourceId ? ctx.playset.results[sourceId]?.text : ctx.prompt
        if (sourceId && !prompt?.trim()) throw Error('未收到指定 Mod 的提示词，请检查播放集顺序和数字 ID')
        ctx.prompt = [resources['h3.prefix'], prompt, resources['h3.suffix']]
          .filter((v) => typeof v === 'string' && v.trim())
          .join(' ')
          .trim()
      }
      const raw = await guest(compile(mod.code), ctx, call, signal)
      if (mod.meta.companion && !data.draft) {
        const message = z.object({ text: z.string() }).safeParse(raw)
        if (message.success) this.say?.(mod, message.data.text)
      }
      if (mod.hash === h3Hash && task.h3) {
        const { h3 } = z.object({ h3: z.object({ prompt: z.string().min(1).max(8000) }) }).parse(raw)
        this.engines.close()
        if (!graph) return { text: await executeH3(this.db, task, h3.prompt, signal, () => this.save(task)) }
        const clips = task.blueprint!.clips!
        const clip = clips.find((c) => c.node === input?.nodeId)
        if (!clip) throw Error('找不到视频节点的执行参数')
        const generated: GraphMedia = { images: new Map(), videos: [] }
        const wired = []
        for (const v of input?.media ?? []) {
          if (v.asset) {
            wired.push({ id: v.asset, kind: v.type })
            continue
          }
          if (v.type === 'video') {
            const prior = clips.find((c) => c.id === v.value)
            if (!prior?.video || !task.blueprint!.done.includes(prior.node))
              throw Error('上游尚未生成参考视频')
            const { file } = await outputFile(this.db, task.id, prior.id)
            generated.videos.push({ id: prior.id, kind: 'video', name: prior.video, path: file })
            wired.push({ id: prior.id, kind: v.type })
          } else if (v.type === 'image') {
            const id = randomUUID()
            generated.images.set(id, toImage(lookup(String(v.value)), v.scale ?? 255))
            wired.push({ id, kind: v.type })
          } else throw Error('缺少参考音频')
        }
        const settings = clip.h3.settings
        settings.refs = mergedRefs(settings, wired)
        checkH3(this.db, clip.h3, generated)
        clip.started = Date.now()
        const child: Entry = {
          ...task,
          id: clip.id,
          h3: clip.h3,
          videoFolder: clip.videoFolder,
          video: undefined
        }
        const text = await executeH3(
          this.db,
          child,
          h3.prompt,
          signal,
          () => {
            task.text = clip.label + ' · ' + child.text
            this.save(task)
          },
          generated
        )
        clip.video = child.video
        clip.report = text
        if (clip.id === task.id) task.video = clip.video
        this.save(task)
        return clip.video ? { text, outputs: { video: clip.id } } : { text }
      }
      if (!input && meta.blueprint?.outputs) {
        const result = z
          .object({ outputs: z.record(z.string(), z.union([z.string(), z.boolean(), z.number()])) })
          .safeParse(raw)
        if (result.success) {
          const lines: string[] = []
          const view = response.parse(raw)
          for (const pin of component(meta).outputs) {
            const value = result.data.outputs[pin.key]
            if (value === undefined) continue
            checkPin(pin, value)
            if (pin.type === 'image') view.image = String(value)
            else if (pin.type === 'tensor') view.tensor = String(value)
            else lines.push(pin.label + ' · ' + String(value))
          }
          if (lines.length) view.text ??= lines.join('\n').slice(0, 262144)
          return view
        }
      }
      return raw
    }
    if (graph) {
      const original = source
      answer = await runGraph(graph, {
        task,
        signal,
        notify: () => this.save(task),
        invoke,
        feed: ({ shape, data }) => {
          const handle = randomUUID()
          const values = new Float32Array(data)
          used += values.byteLength
          if (used > 192 << 20) throw Error('张量缓存超过上限')
          tensors.set(handle, { name: 'input', shape, values })
          return handle
        },
        tensor: (h, preview) => {
          if (preview && tensors.has(h)) return tensors.get(h)!
          return lookup(h)
        },
        image: (node) => {
          const asset = node.asset && this.db.get('h3Assets', node.asset.id)
          const picture = asset?.kind === 'image' ? nativeImage.createFromPath(asset.path) : original
          if (!picture || picture.isEmpty()) throw Error('请选择有效输入图片')
          const handle = randomUUID()
          const pixels = toPixels(picture, bitmap.parse({ image: true }))
          used += pixels.values.byteLength
          if (used > 192 << 20) throw Error('张量缓存超过上限')
          tensors.set(handle, { ...pixels, name: 'image' })
          allowed = undefined
          return handle
        }
      })
      allowed = undefined
    } else if (extension) {
      const rendered: { name: string; text: string }[] = []
      const primary: Partial<z.infer<typeof response>> = {}
      for (const mod of plan?.mods ?? [extension]) {
        const result = response.parse(await invoke(mod))
        if (!plan) {
          answer = result
          break
        }
        if (result.tensor) lookup(result.tensor)
        results[mod.workshopId!] = { text: result.text?.slice(0, 8192), tensor: result.tensor }
        if (result.text) {
          primary.text ??= result.text
          rendered.push({ name: mod.meta.name, text: result.text.slice(0, 8192) })
        }
        if (!primary.image && result.image) {
          lookup(result.image)
          primary.image = result.image
          primary.scale = result.scale
        }
        primary.boxes ??= result.boxes
      }
      if (plan) {
        if (rendered.length > 1) task.layers = rendered.slice(1)
        answer = primary
      }
    } else {
      const shape = data.shape
        .trim()
        .split(/[x×,，\s]+/)
        .map(Number)
      const values = source
        ? []
        : data.prompt
            .replace(/[\[\]]/g, '')
            .trim()
            .split(/[\s,，]+/)
            .map(Number)
      const t = data.audio
        ? { handle: 'audio' }
        : source
          ? {
              image: true,
              width: shape[0] || undefined,
              height: shape[1] || undefined,
              color: shape[2] === 1 ? 'gray' : 'rgb'
            }
          : { shape: data.shape.trim() ? shape : [values.length], data: values }
      if (data.audio)
        tensors.set('audio', {
          name: 'audio',
          shape: data.shape ? shape : [data.audio.length],
          values: data.audio
        })
      if (!source && !data.audio && !data.prompt.trim()) throw Error('请提供输入数据')
      const result = await infer({ inputs: { [data.input]: t }, outputs: [data.output] })
      const first = lookup(result[0].handle)
      answer = {
        text: result
          .map(
            (r) =>
              r.name +
              '  [' +
              r.shape.join(' × ') +
              ']\n' +
              JSON.stringify(r.data ?? Array.from(lookup(r.handle).values.slice(0, 64))) +
              (r.data ? '' : ' …')
          )
          .join('\n'),
        image:
          source && first.shape.length === 3 && [1, 3].includes(first.shape[2]) ? result[0].handle : undefined
      }
    }
    signal.throwIfAborted()
    const result = response.parse(answer)
    if (!result.text && !result.image && !result.boxes) throw Error('应用没有返回文本或图片')
    task.text = result.text || ''
    if (result.image) {
      task.image = task.id + '.png'
      await writeFile(join(this.db.root, 'outputs', task.image), toImage(lookup(result.image), result.scale))
    }
    if (result.boxes) task.boxes = result.boxes
  }
}
