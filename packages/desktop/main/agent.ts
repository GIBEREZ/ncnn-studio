import { app, type BrowserWindow, dialog } from 'electron'
import { randomUUID, createHash } from 'node:crypto'
import { resolveSet } from '../../protocol/playsets'
import type { Graph } from '../../protocol/blueprint'
import { taskActive } from '../../protocol'
import {
  agentAction,
  empty,
  graphCall,
  flowTool,
  hostTools,
  modCall,
  modTool,
  taskArg,
  type AgentState,
  type Grant
} from '../../protocol/agent'
import type { Store } from './store'
import type { Tasks } from './tasks'
import { pickH3 } from './h3'
import { Codex } from './codex'
import { McpTransport } from './mcp'

const stamp = (g: Graph) => createHash('sha256').update(JSON.stringify(g)).digest('hex')
const clean = (s: string) => s.replace(/[A-Za-z]:[\\/][^\r\n]*/g, '[本机路径]')
async function accept(w: BrowserWindow, message: string, detail: string) {
  if (w.isDestroyed()) return false
  const res = await dialog.showMessageBox(w, {
    type: 'question',
    message,
    detail,
    buttons: ['取消', '允许'],
    defaultId: 0,
    cancelId: 0
  })
  return res.response === 1
}
export class AgentService {
  private transport = new McpTransport()
  private settings
  private codex: Codex
  private error?: string
  private auto = false
  private approving = false
  private grants: Grant[] = []
  private jobs = new Set<string>()
  private epoch = 0
  private catalog
  private writing = false
  constructor(
    private db: Store,
    private tasks: Tasks,
    private window: () => BrowserWindow | undefined,
    private busy: () => boolean
  ) {
    this.settings = db.get('agent', 'local') ?? {
      enabled: false,
      endpoint: randomUUID(),
      publications: {} as Record<string, string>
    }
    this.codex = new Codex(this.settings.endpoint)
    this.catalog = this.discover()
  }
  private discover() {
    const set = this.db.loadedSet
    const plan = resolveSet(set, this.db.list('apps'), this.db.list('models'))
    const mods = plan.mods.filter((a) => a.enabled && a.current && a.workshopId)
    const available = new Set(mods.map((m) => m.workshopId))
    const graphs = this.db.list('blueprints').map((g) => ({
      g,
      enabled: this.settings.publications[g.id] === stamp(g),
      available: g.nodes.length > 0 && g.nodes.every((n) => !/^\d/.test(n.mod) || available.has(n.mod))
    }))
    const tools = [...hostTools]
    for (const a of mods) tools.push(modTool(a.meta, a.workshopId!).tool)
    for (const { g, enabled, available } of graphs) if (enabled && available) tools.push(flowTool(g).tool)
    return { set, plan, mods, graphs, tools }
  }
  refresh() {
    const next = this.discover()
    const changed = JSON.stringify(next.tools) !== JSON.stringify(this.catalog.tools)
    if (
      changed ||
      JSON.stringify(next.set) !== JSON.stringify(this.catalog.set) ||
      next.mods.some((m, i) => m.hash !== this.catalog.mods[i]?.hash)
    ) {
      this.auto = false
      this.epoch++
    }
    this.catalog = next
    if (changed) this.transport.changed()
  }
  async start() {
    if (!this.settings.enabled) return
    if (process.platform !== 'win32') {
      this.error = '本地 MCP 目前支持 Windows'
      return
    }
    try {
      await this.transport.start(this.settings.endpoint, {
        version: app.getVersion(),
        tools: () => this.catalog.tools,
        call: (name, args, signal) => this.call(name, args, signal)
      })
      this.error = undefined
    } catch {
      this.error = '无法启动本地通道，请检查同一资料库是否已在其他实例打开。'
    }
  }
  stop() {
    this.transport.stop()
    this.auto = false
    this.epoch++
    this.grants = []
    this.jobs.clear()
  }
  private state(): AgentState {
    return {
      enabled: this.transport.listening,
      clients: this.transport.clients,
      error: this.error,
      auto: this.auto,
      endpoint: this.settings.endpoint,
      config: this.codex.config,
      tools: this.catalog.tools,
      assets: this.grants,
      graphs: this.catalog.graphs.map(({ g, enabled, available }) => ({
        id: g.id,
        name: g.name,
        enabled,
        available
      }))
    }
  }
  async manage(w: BrowserWindow, payload: unknown) {
    const a = agentAction.parse(payload)
    if (a.op === 'state') return this.state()
    if (a.op === 'probe') return this.codex.probe()
    if (a.op === 'test') return this.codex.test()
    if (this.writing) throw Error('请等待当前操作完成')
    this.writing = true
    try {
      if (a.op === 'connect' || a.op === 'remove') {
        const adding = a.op === 'connect'
        if (adding && !this.transport.listening) throw Error('请先开启 MCP 服务')
        if (
          !(await accept(
            w,
            adding ? '将 NCNN Studio 接入 Codex？' : '移除 Codex 中的 NCNN Studio？',
            '将通过 Codex CLI ' +
              (adding ? '添加' : '移除') +
              '当前用户的 ncnn_studio 服务。其他配置保留。\n\n' +
              this.codex.config
          ))
        )
          return this.codex.probe()
        return await this.codex.update(adding)
      }
      if (a.op === 'enabled') {
        this.settings.enabled = a.value
        if (a.value) await this.start()
        else {
          this.stop()
          this.error = undefined
        }
      }
      if (a.op === 'auto') {
        if (a.value && !this.transport.listening) throw Error('服务未启动')
        const epoch = this.epoch
        if (
          a.value &&
          !(await accept(
            w,
            '允许本次服务自动提交任务？',
            '连接到此本地通道的客户端可以运行已加载的 Mod 和发布的蓝图，使用已共享素材并读取任务结果。可能占用 GPU、读写 Mod 存储并生成文件。切换播放集、关闭服务或退出后恢复逐次确认。'
          ))
        )
          return this.state()
        this.auto = a.value && epoch === this.epoch
      }
      if (a.op === 'share') {
        if (!this.transport.listening) throw Error('服务未启动')
        const list = await pickH3(this.db, w, a.kind)
        for (const { name, id, kind } of list)
          if (!this.grants.some((x) => x.id === id) && this.grants.length < 64)
            this.grants.push({ name, id, kind })
      }
      if (a.op === 'revoke') {
        this.grants = this.grants.filter((g) => g.id !== a.id)
        this.epoch++
      }
      if (a.op === 'graph') {
        const g = this.db.get('blueprints', a.id)
        if (!g) throw Error('蓝图不存在')
        if (a.value) {
          if (
            !(await accept(
              w,
              '发布蓝图「' + g.name + '」？',
              '调用者可以替换文本输入，使用这版蓝图已绑定的素材、输出位置和参数，并读取结果。保存改动后需重新发布。'
            ))
          )
            return this.state()
          this.settings.publications[a.id] = stamp(g)
        } else delete this.settings.publications[a.id]
        this.refresh()
      }
      this.db.set('agent', 'local', this.settings)
      return this.state()
    } finally {
      this.writing = false
    }
  }
  private async call(name: string, args: unknown, signal: AbortSignal) {
    const { plan, mods, set, graphs, tools } = this.catalog
    if (name === 'studio_status') {
      empty.parse(args)
      return { playset: set.name, tools: tools.map((t) => t.name), issues: plan.issues, confirm: !this.auto }
    }
    if (name === 'studio_assets') {
      empty.parse(args)
      return { assets: this.grants }
    }
    if (name === 'studio_task' || name === 'studio_cancel') {
      const { taskId } = taskArg.parse(args)
      const t = this.jobs.has(taskId) && this.db.get('entries', taskId)
      if (!t) throw Error('未找到本次服务的任务')
      if (name === 'studio_cancel' && taskActive(t.status)) this.tasks.cancel(taskId)
      const row = this.db.get('entries', taskId)!
      return {
        taskId,
        status: row.status,
        done: !taskActive(row.status),
        message: clean(row.text).slice(0, 4096),
        completed: row.blueprint?.done.length,
        total: row.blueprint?.total,
        ms: row.ms,
        outputs: row.layers?.map(({ name, port, type, text }) => ({
          name,
          port,
          type,
          value: type === 'boolean' ? text === 'true' : type === 'number' ? Number(text) : clean(text)
        })),
        image: row.image,
        videos: row.blueprint?.clips?.filter((c) => c.video).map((c) => ({ name: c.label, file: c.video }))
      }
    }
    if (this.busy()) throw Error('Studio 正在更新本地资源')
    const mod = mods.find((m) => 'mod_' + m.workshopId === name)
    const flow = graphs.find(
      ({ g, enabled, available }) => enabled && available && 'flow_' + g.id.replaceAll('-', '') === name
    )
    if (!mod && !flow) throw Error('请刷新工具清单')
    const request = mod ? modCall(mod.meta, mod.workshopId!, args, this.grants) : graphCall(flow!.g, args)
    const epoch = this.epoch
    if (!this.auto) {
      if (this.approving) throw Error('请先完成上一个授权请求')
      const w = this.window()
      if (!w || w.isDestroyed()) throw Error('请先打开 Studio 主窗口')
      this.approving = true
      try {
        const detail = [
          '播放集 · ' + set.name,
          name,
          mod
            ? '权限 · ' + (mod.meta.permissions.join(', ') || '无额外权限')
            : '使用已发布蓝图的素材和输出设置',
          '任务结果将返回调用方。',
          JSON.stringify(args).slice(0, 1200)
        ]
        if (
          !(await accept(
            w,
            '允许本地 MCP 运行「' + (mod?.meta.name ?? flow!.g.name) + '」？',
            detail.join('\n')
          ))
        )
          throw Error('用户取消授权')
      } finally {
        this.approving = false
      }
    }
    signal.throwIfAborted()
    if (epoch !== this.epoch || !this.transport.listening || this.busy())
      throw Error('工具或权限已变化，请重新提交')
    const taskId = this.tasks.runBlueprint(request.graph, undefined, {
      feeds: request.feeds,
      active: plan.order
    })
    this.jobs.add(taskId)
    if (this.jobs.size > 1024) this.jobs.delete(this.jobs.values().next().value!)
    return { taskId, tool: name, next: 'studio_task' }
  }
}
