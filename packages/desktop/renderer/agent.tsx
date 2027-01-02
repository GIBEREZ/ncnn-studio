import { useEffect, useState } from 'react'
import {
  Cable,
  Check,
  ChevronRight,
  CirclePlay,
  Copy,
  FilePlus2,
  Layers3,
  RefreshCw,
  Trash2,
  Workflow
} from 'lucide-react'
import type { AgentAction, AgentState, Connection } from '../../protocol/agent'
import { go, perform, Title, toast, useUI } from './ui'
import './agent.css'

const labels = {
  available: '可接入',
  missing: '未找到 CLI',
  connected: '已配置',
  conflict: '同名配置已存在',
  disabled: '配置已停用',
  unknown: '检测失败'
}
const kinds = { image: '图片', audio: '音频', video: '视频', lora: 'LoRA' } as const
export function AgentPage() {
  const { s } = useUI()
  const [service, show] = useState<AgentState>()
  const [cli, probe] = useState<Connection>()
  const [busy, setBusy] = useState(false)
  const [kind, choose] = useState<keyof typeof kinds>('image')
  async function run(a: AgentAction) {
    setBusy(true)
    try {
      const data = await perform<Connection | AgentState | number>('agent', a)
      if (typeof data === 'string') probe(data)
      else if (typeof data === 'number') toast('本地连接正常，发现 ' + data + ' 个工具')
      else if (data) show(data)
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    let active = true
    async function sync() {
      const state = await perform<AgentState>('agent', { op: 'state' })
      if (active && state) show(state)
    }
    void sync()
    void run({ op: 'probe' })
    const timer = setInterval(() => {
      if (!document.hidden) void sync()
    }, 3000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [])
  if (!service) return <p>正在读取服务状态…</p>
  const { enabled, clients, tools, auto, config } = service
  const remove = cli === 'connected' || cli === 'disabled'
  return (
    <>
      <Title title="Agent 集成" sub="通过本地 MCP 让 Codex 调用 Studio。连接期间请保持 Studio 运行。">
        <button
          role="switch"
          aria-label="MCP 服务"
          aria-checked={enabled}
          disabled={busy}
          className={enabled ? 'btn' : 'primary'}
          onClick={() => run({ op: 'enabled', value: !enabled })}
        >
          <Cable />
          {enabled ? '关闭 MCP 服务' : '开启 MCP 服务'}
        </button>
      </Title>
      <section className="card agentCard">
        <div className="line wrap">
          <span className="agentMark" aria-hidden="true">
            ›_
          </span>
          <div className="grow">
            <h2>Codex</h2>
            <small>
              {cli ? labels[cli] : '正在检测'} · STDIO ·{' '}
              {enabled ? (clients ? clients + ' 个本地连接' : '等待连接') : '服务已关闭'}
            </small>
          </div>
          <button
            className="icon"
            title="重新检测 Codex"
            disabled={busy}
            onClick={() => run({ op: 'probe' })}
          >
            <RefreshCw />
          </button>
          <button className="btn" disabled={busy || !enabled} onClick={() => run({ op: 'test' })}>
            <CirclePlay />
            测试连接
          </button>
          <button
            className={remove ? 'btn' : 'primary'}
            disabled={busy || (!remove && (!enabled || cli !== 'available'))}
            onClick={() => run({ op: remove ? 'remove' : 'connect' })}
          >
            {remove ? '移除配置' : '接入 Codex'}
          </button>
        </div>
        {service.error && <p className="danger">{service.error}</p>}
        <details>
          <summary>查看手动配置</summary>
          <p>
            将以下内容合并到 Codex 的 config.toml。遇到同名服务时请先核对现有配置。接入后重新打开 Codex 会话。
          </p>
          <pre>{config}</pre>
          <button
            className="btn compact"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(config)
                toast('已复制 Codex 配置')
              } catch {
                toast('请手动复制上方配置', true)
              }
            }}
          >
            <Copy />
            复制配置
          </button>
        </details>
        <label className="line">
          <input
            type="checkbox"
            disabled={busy || !enabled}
            checked={auto}
            onChange={(e) => run({ op: 'auto', value: e.target.checked })}
          />
          本次服务允许自动运行，跳过逐次确认
        </label>
        <small>
          接入后可读取工具说明、共享素材名称和调用结果。使用云端 Agent 时，这些内容可能随请求发送给服务商。
        </small>
      </section>
      <section className="card agentCard">
        <div className="line wrap">
          <div className="grow">
            <h2>可用工具 · {tools.length}</h2>
            <small>
              已加载「{s.loadedSet.name}」 · {enabled ? '服务已开启' : '仅预览'}
            </small>
          </div>
          <button className="btn" onClick={() => go('播放集')}>
            <Layers3 />
            管理播放集
            <ChevronRight />
          </button>
        </div>
        {tools.length === 4 && <p>在播放集中启用 Mod 并点击「加载该播放集」，这里会自动生成对应的工具。</p>}
        {[...tools.slice(4), ...tools.slice(0, 4)].map((t) => (
          <details key={t.name}>
            <summary>
              <code>{t.name}</code>
              <small>{t.description.split('\n')[0]}</small>
            </summary>
            <p>{t.description}</p>
            <pre>{JSON.stringify(t.inputSchema, null, 2)}</pre>
          </details>
        ))}
      </section>
      <section className="card agentCard">
        <div className="line wrap">
          <div className="grow">
            <h2>蓝图工具</h2>
            <small>发布已保存的版本。编辑后需要重新发布，所用 Mod 须在已加载播放集中启用。</small>
          </div>
          <button className="btn" onClick={() => go('任务中心')}>
            <Workflow />
            编辑蓝图
          </button>
        </div>
        {!service.graphs.length && <p>在任务中心保存一张蓝图后，可在这里发布。</p>}
        {service.graphs.map((g) => (
          <div className="line" key={g.id}>
            <strong className="grow">{g.name}</strong>
            {!g.available && <small>请检查组件与播放集</small>}
            <button
              className="btn compact"
              disabled={busy || (!g.enabled && !g.available)}
              onClick={() => run({ op: 'graph', id: g.id, value: !g.enabled })}
            >
              {g.enabled ? (
                <>
                  <Check />
                  取消发布
                </>
              ) : (
                '发布为 MCP 工具'
              )}
            </button>
          </div>
        ))}
      </section>
      <section className="card agentCard">
        <div className="line wrap">
          <div className="grow">
            <h2>共享素材 · {service.assets.length} / 64</h2>
            <small>只共享选中的素材。关闭服务或退出后自动清空。</small>
          </div>
          <select
            aria-label="素材类型"
            value={kind}
            onChange={(e) => choose(e.target.value as keyof typeof kinds)}
          >
            {Object.entries(kinds).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <button
            className="btn"
            disabled={busy || !enabled || service.assets.length >= 64}
            onClick={() => run({ op: 'share', kind })}
          >
            <FilePlus2 />
            选择文件
          </button>
        </div>
        {service.assets.map((a) => (
          <div className="line" key={a.id}>
            <span className="grow">
              {a.name}
              <code>{a.id}</code>
            </span>
            <button
              className="icon"
              title="取消共享"
              disabled={busy}
              onClick={() => run({ op: 'revoke', id: a.id })}
            >
              <Trash2 />
            </button>
          </div>
        ))}
      </section>
    </>
  )
}
