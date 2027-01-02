import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { app } from 'electron'
import { engineDir } from './runtime'
import type { Connection } from '../../protocol/agent'

const run = promisify(execFile)
const key = 'ncnn_studio'
export class Codex {
  private get cli() {
    // Do not resolve an executable from the current project or a Mod directory.
    const local = process.env.LOCALAPPDATA
    const file = local && join(local, 'Programs', 'OpenAI', 'Codex', 'bin', 'codex.exe')
    return file && existsSync(file) ? file : undefined
  }
  constructor(private endpoint: string) {}
  private get args() {
    return [
      app.isPackaged ? join(engineDir(), 'studio.cjs') : join(app.getAppPath(), 'packages/cli/studio.cjs'),
      this.endpoint
    ]
  }
  get config() {
    return [
      '[mcp_servers.' + key + ']',
      'command = ' + JSON.stringify(process.execPath),
      'args = ' + JSON.stringify(this.args),
      'env = { ELECTRON_RUN_AS_NODE = "1" }'
    ].join('\n')
  }
  private invoke(args: string[]) {
    const cli = this.cli
    if (!cli) throw Error('未找到 Codex CLI，请使用手动配置')
    return run(cli, ['mcp', ...args], {
      timeout: 12000,
      windowsHide: true,
      maxBuffer: 256 * 1024,
      encoding: 'utf8'
    })
  }
  async probe(): Promise<Connection> {
    if (!this.cli) return 'missing'
    try {
      const { stdout } = await this.invoke(['get', key, '--json'])
      const row = JSON.parse(stdout)
      const t = row.transport
      if (
        t?.type !== 'stdio' ||
        t.command !== process.execPath ||
        JSON.stringify(t.args) !== JSON.stringify(this.args) ||
        t.env?.ELECTRON_RUN_AS_NODE !== '1'
      )
        return 'conflict'
      return row.enabled ? 'connected' : 'disabled'
    } catch (e) {
      return String((e as { stderr?: string }).stderr).includes("No MCP server named 'ncnn_studio' found")
        ? 'available'
        : 'unknown'
    }
  }
  async update(add: boolean) {
    const state = await this.probe()
    if (add ? state !== 'available' : state !== 'connected' && state !== 'disabled')
      throw Error('Codex 配置已变化，请重新检测。不会覆盖其他同名配置。')
    try {
      await this.invoke(
        add
          ? ['add', key, '--env', 'ELECTRON_RUN_AS_NODE=1', '--', process.execPath, ...this.args]
          : ['remove', key]
      )
    } catch {
      throw Error('Codex 未完成配置，请检查 CLI 或使用手动配置')
    }
    return this.probe()
  }
  async test() {
    try {
      const { stdout } = await run(process.execPath, [...this.args, 'list'], {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        timeout: 8000,
        windowsHide: true,
        encoding: 'utf8',
        maxBuffer: 4 << 20
      })
      const data = JSON.parse(stdout)
      if (Array.isArray(data.tools) && data.tools.some((t: { name: string }) => t.name === 'studio_status'))
        return data.tools.length
    } catch {
      /* Do not forward process arguments or raw errors. */
    }
    throw Error('本地 MCP 自检失败，请检查服务开关和安装文件')
  }
}
