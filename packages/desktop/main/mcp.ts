import { createServer, type Server, type Socket } from 'node:net'
import { z } from 'zod'
import type { Tool } from '../../protocol/agent'

const request = z
  .object({
    jsonrpc: z.literal('2.0'),
    id: z.union([z.string().max(256), z.number().int()]).optional(),
    method: z.string().max(120),
    params: z.record(z.string(), z.unknown()).optional()
  })
  .strict()
const invocation = z
  .object({
    name: z.string().max(128),
    arguments: z.record(z.string(), z.unknown()).optional(),
    _meta: z.record(z.string(), z.unknown()).optional()
  })
  .strict()
const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const LIMIT = 1 << 20
export type McpHost = {
  version: string
  tools: () => Tool[]
  call: (name: string, args: unknown, signal: AbortSignal) => Promise<object>
}
function peer(socket: Socket, host: McpHost) {
  let pending = '',
    phase: 'new' | 'starting' | 'ready' = 'new'
  const running = new Map<string | number, AbortController>()
  function send(body: object) {
    if (socket.destroyed) return
    if (socket.writableLength > 4 * LIMIT) {
      socket.destroy()
      return
    }
    socket.write(JSON.stringify({ jsonrpc: '2.0', ...body }) + '\n')
  }
  function error(id: unknown, code: number, message: string) {
    send({ id, error: { code, message } })
  }
  async function line(raw: string) {
    let packet: unknown
    try {
      packet = JSON.parse(raw)
    } catch {
      return error(null, -32700, 'Invalid JSON')
    }
    const parsed = request.safeParse(packet)
    if (!parsed.success) return error(null, -32600, 'Invalid request')
    const { id, method, params = {} } = parsed.data
    if (id === undefined) {
      if (method === 'notifications/initialized' && phase === 'starting') phase = 'ready'
      if (method === 'notifications/cancelled') running.get(params.requestId as string | number)?.abort()
      return
    }
    const result = (result: unknown) => send({ id, result })
    if (method === 'ping') return result({})
    if (method === 'initialize' && phase === 'new') {
      if (typeof params.protocolVersion !== 'string') return error(id, -32602, 'Missing protocol version')
      phase = 'starting'
      return result({
        protocolVersion: versions.includes(params.protocolVersion) ? params.protocolVersion : versions[0],
        capabilities: { tools: { listChanged: true } },
        serverInfo: { name: 'ncnn-studio', version: host.version }
      })
    }
    if (phase !== 'ready') return error(id, -32600, 'Initialize first')
    if (method === 'tools/list') return result({ tools: host.tools() })
    if (method !== 'tools/call') return error(id, -32601, 'Method not found')
    const decoded = invocation.safeParse(params)
    if (!decoded.success || running.has(id)) return error(id, -32602, 'Invalid tool call')
    const { name, arguments: args = {} } = decoded.data
    if (!host.tools().some((t) => t.name === name)) return error(id, -32602, '工具不可用，请刷新已加载播放集')
    if (running.size >= 8) return error(id, -32000, 'Too many requests')
    const ctl = new AbortController()
    running.set(id, ctl)
    try {
      const data = await host.call(name, args, ctl.signal)
      if (!ctl.signal.aborted)
        result({ content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data })
    } catch (e) {
      const issue = e instanceof z.ZodError ? e.issues[0] : undefined
      const text = issue
        ? '参数 ' + issue.path.join('.') + ' · ' + issue.message
        : e instanceof Error
          ? e.message
          : '执行失败'
      if (!ctl.signal.aborted)
        result({ isError: true, content: [{ type: 'text', text: text.slice(0, 500) }] })
    } finally {
      running.delete(id)
    }
  }
  socket.setEncoding('utf8')
  socket.on('error', () => socket.destroy())
  socket.on('close', () => {
    for (const c of running.values()) c.abort()
  })
  socket.on('data', (chunk: string) => {
    pending += chunk
    let end
    while ((end = pending.indexOf('\n')) !== -1) {
      const raw = pending.slice(0, end)
      pending = pending.slice(end + 1)
      if (Buffer.byteLength(raw) > LIMIT) return socket.destroy()
      if (raw.trim()) void line(raw).catch(() => socket.destroy())
    }
    if (pending.length > LIMIT) socket.destroy()
  })
  return () => {
    if (phase === 'ready') send({ method: 'notifications/tools/list_changed' })
  }
}
export class McpTransport {
  private server?: Server
  private peers = new Map<Socket, () => void>()
  get clients() {
    return this.peers.size
  }
  get listening() {
    return !!this.server?.listening
  }
  async start(endpoint: string, host: McpHost) {
    if (this.server) return
    const server = createServer((socket) => {
      if (this.peers.size >= 16 || this.server !== server) return socket.destroy()
      this.peers.set(socket, peer(socket, host))
      socket.once('close', () => this.peers.delete(socket))
    })
    this.server = server
    await new Promise<void>((resolve, reject) => {
      server.on('error', (err) => {
        this.stop()
        reject(err)
      })
      server.listen('\\\\.\\pipe\\ncnn-studio-' + endpoint, () => resolve())
    })
  }
  changed() {
    for (const notify of this.peers.values()) notify()
  }
  stop() {
    this.server?.close()
    this.server = undefined
    for (const s of this.peers.keys()) s.destroy()
    this.peers.clear()
  }
}
