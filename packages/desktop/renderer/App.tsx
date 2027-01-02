import { useEffect, useState } from 'react'
import {
  ListMusic,
  Cable,
  SquarePen,
  PanelsTopLeft,
  PackageOpen,
  Blocks,
  Boxes,
  Workflow,
  Cpu,
  Code2,
  Settings2,
  Sun,
  Moon,
  ChevronDown,
  LoaderCircle,
  CheckCircle2,
  X,
  TriangleAlert,
  Plus
} from 'lucide-react'
import logo from '../../../assets/ncnn.svg'
import { backends, precisions, taskActive } from '../../protocol'
import {
  useUI,
  api,
  pages,
  go,
  update,
  refresh,
  problem,
  menu,
  Modal,
  ModelDialog,
  DeviceForm,
  configure,
  popup,
  newSession,
  start,
  travel
} from './ui'
import { Models, Workshop, Developer, Environments, SettingsPage } from './pages'
import { TaskCenter } from './blueprint'
import { AgentPage } from './agent'
import { Playsets } from './playsets'
import { h3Id } from '../../protocol/h3'
import Workspace from './workspace'
import { WindowBar } from './window-bar'
import { WorkspaceList } from './workspace-list'

const icons = [PanelsTopLeft, PackageOpen, Blocks, Boxes, Workflow, Cpu, Code2, Settings2, ListMusic, Cable]
export default function App() {
  const { s, page, session, appId, menu: dialog, fold, toast, error, loading } = useUI()
  const [dark, setDark] = useState(matchMedia('(prefers-color-scheme:dark)').matches)
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme:dark)')
    const change = () => setDark(media.matches)
    media.addEventListener('change', change)
    const off = api.changed(() => void refresh().catch(problem))
    const log = api.log((text) => update((d) => ({ log: (d.log + text).slice(-5000) })))
    void refresh().catch(problem)
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return
      if (!popup && e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault()
        travel(e.key === 'ArrowLeft' ? 'past' : 'future')
      }
      if (e.ctrlKey && e.key === 'n') {
        e.preventDefault()
        void newSession()
      }
      if (!popup && e.ctrlKey && e.key === 'b') {
        e.preventDefault()
        update({ fold: !useUI.getState().fold })
      }
    }
    document.addEventListener('keydown', key)
    return () => {
      off()
      log()
      media.removeEventListener('change', change)
      document.removeEventListener('keydown', key)
    }
  }, [])
  if (!s) return <div className="startup">{toast || '正在打开 NCNN Studio…'}</div>
  const env = s.envs.find((x) => x.id === s.settings.env) || s.envs[0],
    device = env.devices[s.settings.device] || env.devices[0]
  const hasH3 = s.apps.find((a) => a.current && a.enabled && a.meta.id === h3Id)
  const inH3 = page === '工作台' && hasH3 && appId === h3Id
  const h3Set =
    page === '工作台' &&
    hasH3 &&
    '@' + s.loadedSet.id === appId &&
    s.loadedSet.items.some((item) => item.enabled && item.id === hasH3.workshopId)
  const isDark = s.settings.theme === 'dark' || (s.settings.theme === 'system' && dark)
  document.documentElement.dataset.theme = isDark ? 'dark' : 'light'
  const toggleTheme = () => void configure({ theme: isDark ? 'light' : 'dark' })
  const running = s.entries.filter((t) => taskActive(t.status))
  const count = running.length
  const inGroup = page === '工作台' && (!!appId || s.sessions.some((row) => row.id === session))
  const nav = (index: number) => {
    const Icon = icons[index],
      name = pages[index]
    return (
      <button
        key={index}
        title={name}
        aria-label={name}
        className={name === page && !inGroup ? 'active' : ''}
        onClick={() => go(name)}
      >
        <Icon />
        <span>{name}</span>
        {name === '任务中心' && count > 0 && <em>{count}</em>}
      </button>
    )
  }
  return (
    <div className={'shell ' + (fold ? 'fold ' : '') + (popup ? 'mini' : '')}>
      <WindowBar toggleTheme={toggleTheme} />
      {!popup && (
        <nav>
          <div className="brand">
            <img src={logo} alt="" />
            <strong>
              NCNN <b>Studio</b>
            </strong>
          </div>
          <button
            className="new"
            aria-label="新建会话"
            title="新建会话 (Ctrl+N)"
            onClick={() => void newSession()}
          >
            <SquarePen />
            <span>新建会话</span>
            <kbd>Ctrl N</kbd>
          </button>
          {[0, 8, 1, 2, 3, 4].map(nav)}
          <WorkspaceList running={new Set(running.map((t) => t.session))} />
          <div className="bottom">{[5, 9, 6, 7].map(nav)}</div>
        </nav>
      )}
      <main>
        <header className="top">
          {popup && (
            <button className="icon" title="新建会话" onClick={() => start(popup || '')}>
              <Plus />
            </button>
          )}
          <strong
            role={page === '任务中心' || page === '播放集' ? 'heading' : undefined}
            aria-level={page === '任务中心' || page === '播放集' ? 1 : undefined}
          >
            {popup ? s.apps.find((a) => a.meta.id === appId)?.meta.name : page}
          </strong>
          <div className="grow" />
          {inH3 || h3Set ? (
            <span className="devicepill">H3 · Vulkan</span>
          ) : (
            <button className="devicepill" title="选择推理设备" onClick={() => menu('device')}>
              <i />
              {backends[device.backend]}
              <span>{precisions[s.settings.precision]}</span>
              <ChevronDown />
            </button>
          )}
          <button className="icon" title={isDark ? '切换浅色' : '切换深色'} onClick={toggleTheme}>
            {isDark ? <Sun /> : <Moon />}
          </button>
        </header>
        {page === '工作台' ? (
          <Workspace key={session} />
        ) : page === '任务中心' ? (
          <TaskCenter />
        ) : page === '播放集' ? (
          <Playsets />
        ) : (
          <div className="scroll">
            <div className="content">
              {page === '模型库' && <Models />}
              {page === '推理环境' && <Environments />}
              {page === '创意工坊' && <Workshop key="local" />}
              {page === '我的应用' && <Workshop key="apps" mine />}
              {page === 'Agent 集成' && <AgentPage />}
              {page === '开发者中心' && <Developer />}
              {page === '设置' && <SettingsPage />}
            </div>
          </div>
        )}
      </main>
      {dialog === 'model' && <ModelDialog />}
      {dialog === 'device' && (
        <Modal title="推理设备" close={() => menu('')}>
          <DeviceForm />
          <div className="actions">
            {!popup && (
              <button className="btn" onClick={() => go('推理环境')}>
                管理环境
              </button>
            )}
            <span className="grow" />
            <button className="primary" onClick={() => menu('')}>
              完成
            </button>
          </div>
        </Modal>
      )}
      {(toast || loading) && (
        <div className={'toast ' + (error && toast ? 'bad' : '')} role="status">
          {toast ? error ? <TriangleAlert /> : <CheckCircle2 /> : <LoaderCircle className="spin" />}
          <span>{toast || loading}</span>
          {toast && (
            <button title="关闭" onClick={() => update({ toast: '' })}>
              <X />
            </button>
          )}
        </div>
      )}
    </div>
  )
}
