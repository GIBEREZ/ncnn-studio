import { useState } from 'react'
import {
  Play,
  Plus,
  ChevronDown,
  ChevronUp,
  Trash2,
  Copy,
  Download,
  GripVertical,
  Layers3,
  ListMusic,
  FolderOpen,
  FileUp,
  ToggleLeft,
  ToggleRight,
  Pencil,
  Box,
  Check
} from 'lucide-react'
import { type Playset } from '../../protocol'
import { resolveSet } from '../../protocol/playsets'
import { Empty, Filter, Modal, perform, refresh, start, Title, toast, useUI } from './ui'

type Row = Playset['items'][number]
export function Playsets() {
  const { s, appId } = useUI()
  const [active, choose] = useState(appId.startsWith('@') ? appId.slice(1) : ''),
    [editing, edit] = useState<Playset>(),
    [picker, pick] = useState(false),
    [search, setQ] = useState('')
  const [drag, move] = useState(-1),
    [launching, busy] = useState(false)
  const current = s.playsets.find((x) => x.id === active) ?? s.playsets[0]
  const entries = [
    ...s.apps
      .filter((a) => a.current)
      .map((a) => ({
        id: a.workshopId!,
        name: a.meta.name,
        about: 'Mod · v' + a.meta.version + (a.enabled ? '' : ' · 已全局停用')
      })),
    ...s.models.map((m) => ({ id: m.workshopId!, name: m.name, about: '模型 · ' + m.id }))
  ]
  const name = (n: string) => entries.find((x) => x.id === n)?.name || '#' + n
  const plan = current && resolveSet(current, s.apps, s.models)
  const save = async (p: Playset) => {
    if (await perform('saveSet', p)) {
      choose(p.id)
      edit(undefined)
      await refresh()
    }
  }
  function create(copy?: Playset) {
    edit({
      id: crypto.randomUUID(),
      name: copy ? copy.name.slice(0, 56) + ' 副本' : '播放集 ' + (s.playsets.length + 1),
      items: copy?.items || []
    })
  }
  const update = (items: Row[]) => save({ ...current, items })
  function reorder(i: number, j: number) {
    if (i < 0 || j < 0 || j >= current.items.length || i === j) return
    const next = [...current.items],
      removed = next.splice(i, 1)
    if (removed.length) {
      next.splice(j, 0, removed[0])
      void update(next)
    }
  }
  function toggle(id: string) {
    const found = current.items.some((m) => m.id === id)
    void update(found ? current.items.filter((m) => m.id !== id) : [...current.items, { id, enabled: true }])
  }
  async function launch() {
    busy(true)
    try {
      const id = await perform<string>('launchSet', current.id)
      if (id) start(id)
    } finally {
      busy(false)
    }
  }
  return (
    <>
      <Title title="播放集" sub="从上往下加载，第一位优先。下层只补充未定义的内容。">
        <button
          className="btn"
          onClick={async () => {
            const p = await perform<Playset>('importSet')
            if (p) choose(p.id)
          }}
        >
          <FileUp />
          导入
        </button>
        <button className="primary" onClick={() => create()}>
          <Plus />
          新建播放集
        </button>
      </Title>
      {!current ? (
        <Empty
          icon={ListMusic}
          title="组合你的模型与 Mod"
          sub="把常用组合保存为播放集，随时启动或切换。每套组合独立保存顺序和开关。"
        >
          <button className="btn" onClick={() => create()}>
            <Plus />
            创建第一个播放集
          </button>
        </Empty>
      ) : (
        <>
          <section className="card setHead">
            <div className="line wrap">
              <select
                className="setChoice"
                aria-label="当前播放集"
                value={current.id}
                onChange={(e) => choose(e.target.value)}
              >
                {s.playsets.map((p) => (
                  <option value={p.id} key={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <button className="icon" title="重命名" onClick={() => edit(current)}>
                <Pencil />
              </button>
              <button className="icon" title="复制播放集" onClick={() => create(current)}>
                <Copy />
              </button>
              <button
                className="icon"
                title="导出播放集"
                onClick={() => perform('exportSet', current.id, '已导出播放集')}
              >
                <Download />
              </button>
              <button
                className="icon"
                title="删除播放集"
                onClick={async () => {
                  if (await perform('deleteSet', current.id)) choose('')
                }}
              >
                <Trash2 />
              </button>
              <span className="grow" />
              <button className="primary" disabled={!!plan.issues.length || launching} onClick={launch}>
                <Play />
                {launching ? '正在校验' : '启动播放集'}
              </button>
            </div>
            <div className="line">
              <small className="grow">
                启用 {plan.order.length} / {current.items.length}　·　{plan.collisions.length} 项覆盖
              </small>
              <button
                className="btn compact"
                onClick={() => {
                  setQ('')
                  pick(true)
                }}
              >
                <Plus />
                添加 Mod 或模型
              </button>
            </div>
            {plan.issues.length > 0 && <div className="notice">{plan.issues.join(' · ')}</div>}
          </section>
          {current.items.length > 0 && (
            <div className="setList card">
              {current.items.map((row, i) => {
                const item = entries.find((x) => x.id === row.id)
                const wins = plan.collisions.filter((c) => c.owner === row.id)
                const hidden = plan.collisions.filter((c) => c.hidden === row.id)
                return (
                  <div
                    key={row.id}
                    draggable
                    onDragStart={(e) => {
                      move(i)
                      e.dataTransfer.setData('text/plain', row.id)
                    }}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault()
                      reorder(drag, i)
                      move(-1)
                    }}
                    onDragEnd={() => move(-1)}
                    className={'setRow ' + (!row.enabled ? 'dim' : '')}
                  >
                    <GripVertical className="handle" />
                    <span className="number">{String(i + 1).padStart(2, '0')}</span>
                    <div className="grow">
                      <h3>
                        {item?.name || '未安装的作品'} {wins.length > 0 && <em>优先</em>}
                      </h3>
                      <small>
                        {item?.about}　#{row.id}
                      </small>
                      {hidden.map((c) => (
                        <div key={c.key} className="conflict">
                          {c.key} 由「{name(c.owner)}」提供
                        </div>
                      ))}
                    </div>
                    <button
                      className="icon"
                      disabled={i === 0}
                      title="上移"
                      onClick={() => reorder(i, i - 1)}
                    >
                      <ChevronUp />
                    </button>
                    <button
                      className="icon"
                      disabled={i === current.items.length - 1}
                      title="下移"
                      onClick={() => reorder(i, i + 1)}
                    >
                      <ChevronDown />
                    </button>
                    <button
                      className="icon toggle"
                      role="switch"
                      aria-label={item?.name || row.id}
                      aria-checked={row.enabled}
                      onClick={() =>
                        update(
                          current.items.map((a) => (a.id === row.id ? { ...a, enabled: !a.enabled } : a))
                        )
                      }
                    >
                      {row.enabled ? <ToggleRight /> : <ToggleLeft />}
                    </button>
                    <button className="icon" title="移出播放集" onClick={() => toggle(row.id)}>
                      <Trash2 />
                    </button>
                  </div>
                )
              })}
            </div>
          )}
          {plan.collisions.length > 0 && (
            <section className="card">
              <h3>覆盖明细</h3>
              {plan.collisions.map((c) => (
                <div className="line wrap" key={c.key + c.hidden}>
                  <code>{c.key}</code>
                  <span className="grow" />
                  <span>{name(c.owner)}</span>
                  <small>优先于 {name(c.hidden)}</small>
                </div>
              ))}
            </section>
          )}
          <p>
            在工作台运行一次，所有已启用的 Mod
            依次处理输入，可共享前序结果。模型作为资源加载，排在首位的模型成为默认模型。导出播放集只保存数字
            ID 与顺序。
          </p>
          {picker && (
            <Modal title="添加 Mod 或模型" close={() => pick(false)}>
              <Filter value={search} change={setQ} placeholder="名称或数字 ID" />
              <div>
                {entries.length === 0 && <p>请先导入模型或订阅应用包。</p>}
                {entries
                  .filter((x) => (x.name + x.id).toLowerCase().includes(search.toLowerCase()))
                  .map((item) => {
                    const checked = current.items.some((m) => m.id === item.id)
                    return (
                      <button className="choice" key={item.id} onClick={() => toggle(item.id)}>
                        {item.about.startsWith('Mod') ? <Layers3 /> : <Box />}
                        <div className="grow text-left">
                          {item.name}
                          <br />
                          <small>
                            {item.about}　#{item.id}
                          </small>
                        </div>
                        {checked ? <Check /> : <Plus />}
                      </button>
                    )
                  })}
              </div>
              <button className="primary" onClick={() => pick(false)}>
                完成
              </button>
            </Modal>
          )}
        </>
      )}
      {editing && (
        <Modal
          title={s.playsets.some((p) => p.id === editing.id) ? '重命名播放集' : '新建播放集'}
          close={() => edit(undefined)}
        >
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault()
              if (!editing.name.trim()) return toast('请输入播放集名称')
              void save(editing)
            }}
          >
            <label>
              播放集名称
              <input
                autoFocus
                maxLength={60}
                value={editing.name}
                onFocus={(e) => e.target.select()}
                onChange={(e) => edit({ ...editing, name: e.target.value })}
              />
            </label>
            <button className="primary" type="submit">
              保存
            </button>
          </form>
        </Modal>
      )}
      <button className="link" onClick={() => perform('folder', 'models')}>
        <FolderOpen />
        打开统一内容目录
      </button>
    </>
  )
}
