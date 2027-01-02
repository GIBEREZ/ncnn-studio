import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Boxes,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  Folder,
  FolderOpen,
  ListMusic,
  LoaderCircle,
  Plus
} from 'lucide-react'
import type { Session, State } from '../../protocol'
import { playsetTarget } from '../../protocol/playsets'
import { h3Id } from '../../protocol/h3'
import { newSession, start, useUI, openApp } from './ui'

type Group = { id: string; name: string; status?: string; sessions: Session[] }

// Session.app is stable across Mod updates. A playset has its own @id and
// remains a single workspace even when multiple Mods contributed to a result.
function workspaceGroups(s: State, active: string) {
  const groups = new Map<string, Group>()
  for (const app of s.apps) {
    if (!app.current) continue
    const id = app.meta.id
    groups.set(id, {
      id,
      name: app.meta.name,
      status: app.enabled ? undefined : '已停用',
      sessions: []
    })
  }
  for (const set of s.playsets) {
    const id = '@' + set.id
    groups.set(id, { id, name: set.name, sessions: [] })
  }
  const originalNames = new Map(s.entries.map((e) => [e.session, e.app]))
  for (const row of s.sessions) {
    const id = row.app
    let group = groups.get(id)
    if (!group) {
      group = id
        ? {
            id,
            name: originalNames.get(row.id) || id,
            status: id.startsWith('@') ? '已删除' : '已卸载',
            sessions: []
          }
        : { id, name: '直接推理', sessions: [] }
      groups.set(id, group)
    }
    group.sessions.push(row)
  }
  const loaded = playsetTarget(s.loadedSet)
  const visible = [...groups.values()].filter(
    (g) => g.sessions.length || g.id === active || g.id === loaded || (!g.status && !g.id.startsWith('@'))
  )
  for (const g of visible) g.sessions.sort((a, b) => b.updated - a.updated)
  return visible.sort((a, b) => (b.sessions[0]?.updated ?? 0) - (a.sessions[0]?.updated ?? 0))
}

export function WorkspaceList({ running }: { running: Set<string> }) {
  const { s, appId } = useUI()
  const groups = useMemo(() => workspaceGroups(s, appId), [s, appId])
  return (
    <section className="workspaces" aria-label="工作区">
      <div className="label">工作区</div>
      <div className="workspaceScroll">
        {groups.map((g) => (
          <WorkspaceGroup key={g.id} group={g} running={running} />
        ))}
        {!groups.length && <small>暂无工作区</small>}
      </div>
    </section>
  )
}

function WorkspaceGroup({ group, running }: { group: Group; running: Set<string> }) {
  const { s, session, page, appId, fold } = useUI()
  const { id, name, sessions, status } = group
  const selected = page === '工作台' && id === appId && sessions.some((row) => row.id === session)
  const current = selected || (page === '工作台' && !!id && id === appId)
  const [collapsed, collapse] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const hasChildren = sessions.length > 0
  const expanded = !collapsed && !fold
  const Icon = !id ? Boxes : id.startsWith('@') ? ListMusic : fold && id === h3Id ? Clapperboard : Folder
  const label = id.startsWith('@') ? '播放集 · ' + name : name
  useEffect(() => {
    const list = root.current?.parentElement
    if (!current || !list) return
    collapse(false)
    // Keep the selection in view when the sidebar is restored or the window shrinks.
    const observer = new ResizeObserver(() => {
      root.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' })
    })
    observer.observe(list)
    return () => observer.disconnect()
  }, [current, selected, session])
  function open() {
    collapse(false)
    const pet = s.apps.find((a) => a.meta.id === id && a.meta.companion && a.enabled && a.current)
    if (pet) return openApp(pet)
    if (sessions.length) start(id, sessions[0].id)
    else if (!status) void newSession(id)
  }
  return (
    <div className="workspaceGroup" ref={root} data-workspace={id}>
      <div className="workspaceHeading" data-current={current}>
        {hasChildren && !fold && (
          <button
            className="workspaceToggle"
            aria-expanded={expanded}
            title={(expanded ? '收起' : '展开') + ' · ' + label}
            onClick={() => collapse(!collapsed)}
          >
            {expanded && Icon === Folder ? <FolderOpen /> : <Icon />}
            {expanded ? <ChevronDown /> : <ChevronRight />}
          </button>
        )}
        <button
          className="workspaceName"
          aria-label={label}
          title={label}
          aria-current={current && (!selected || !expanded) ? 'page' : undefined}
          onClick={open}
        >
          {(!hasChildren || fold) && <Icon />}
          <span>{name}</span>
          {status && <small>{status}</small>}
        </button>
        {!status && !fold && (
          <button className="workspaceAdd" title={'新建会话 · ' + label} onClick={() => void newSession(id)}>
            <Plus />
          </button>
        )}
      </div>
      {expanded &&
        sessions.map((row) => (
          <button
            className="workspaceSession"
            key={row.id}
            title={row.title}
            aria-current={current && row.id === session ? 'page' : undefined}
            onClick={() => start(id, row.id)}
          >
            <span>{row.title}</span>
            {running.has(row.id) && <LoaderCircle className="spin" aria-label="任务进行中" />}
          </button>
        ))}
    </div>
  )
}
