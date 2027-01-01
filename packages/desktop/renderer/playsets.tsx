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
  CircleCheck,
  FolderOpen,
  FileUp,
  ToggleLeft,
  ToggleRight,
  Pencil,
  Box,
  Check
} from 'lucide-react'
import { type Playset } from '../../protocol'
import { defaultSet, resolveSet } from '../../protocol/playsets'
import { Filter, Modal, perform, refresh, start, Title, toast, useUI } from './ui'

type Row = Playset['items'][number]
export function Playsets() {
  const { s } = useUI()
  const { loadedSet } = s
  const [selected, choose] = useState(''),
    [editing, edit] = useState<Playset>(),
    [picker, pick] = useState(false),
    [search, setQ] = useState('')
  const [drag, move] = useState(-1),
    [loading, busy] = useState<'loadSet' | 'launchSet'>()
  const current =
    s.playsets.find((x) => x.id === selected) ??
    s.playsets.find((x) => x.id === loadedSet.id) ??
    loadedSet
  const builtin = current.id === defaultSet.id
  const applied = current.id === loadedSet.id
  const changed =
    applied &&
    (current.items.length !== loadedSet.items.length ||
      current.items.some(
        (item, i) => item.id !== loadedSet.items[i].id || item.enabled !== loadedSet.items[i].enabled
      ))
  const enabled = loadedSet.items.filter((item) => item.enabled).length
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
  const plan = resolveSet(current, s.apps, s.models)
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
      name: copy ? copy.name.slice(0, 56) + ' 副本' : '播放集 ' + s.playsets.length,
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
  async function load(op: 'loadSet' | 'launchSet') {
    busy(op)
    try {
      const target = await perform<string>(op, current.id)
      if (target === undefined) return
      await refresh()
      if (op === 'launchSet') start(target)
      else toast('已加载「' + current.name + '」')
    } finally {
      busy(undefined)
    }
  }
  return (
    <>
      <Title title="播放集" sub="从上往下加载，第一位优先。下次启动将恢复上次加载的配置。">
        <button
          className="btn"
          disabled={!!loading}
          onClick={async () => {
            const p = await perform<Playset>('importSet')
            if (p) choose(p.id)
          }}
        >
          <FileUp />
          导入
        </button>
        <button className="primary" disabled={!!loading} onClick={() => create()}>
          <Plus />
          新建播放集
        </button>
      </Title>
      <fieldset className="setManager" disabled={!!loading} aria-busy={!!loading}>
        <section className="card setHead">
          <div className="line setStatus" role="status">
            <CircleCheck />
            <span>当前已加载</span>
            <strong title={loadedSet.name}>{loadedSet.name}</strong>
            <small>{enabled ? '已启用 ' + enabled + ' 项' : '直接推理'}</small>
          </div>
          <div className="line wrap setControls">
            <select
              className="setChoice"
              aria-label="当前播放集"
              value={current.id}
              onChange={(e) => choose(e.target.value)}
            >
              {s.playsets.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.name}
                  {p.id === loadedSet.id ? ' · 已加载' : ''}
                </option>
              ))}
            </select>
            <div className="actions">
              <button className="icon" disabled={builtin} title="重命名" onClick={() => edit(current)}>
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
                disabled={builtin}
                onClick={async () => {
                  if (await perform('deleteSet', current.id)) choose('')
                }}
              >
                <Trash2 />
              </button>
            </div>
            <div className="actions setActions">
              <button
                className="primary"
                disabled={!!plan.issues.length}
                onClick={() => load('loadSet')}
                title="应用所选配置，留在播放集页面"
              >
                <Layers3 />
                {loading === 'loadSet' ? '正在加载' : '加载该播放集'}
              </button>
              <button
                className="btn"
                disabled={!!plan.issues.length}
                onClick={() => load('launchSet')}
                title="加载所选配置并进入工作台"
              >
                <Play />
                {loading === 'launchSet' ? '正在启动' : '启动播放集'}
              </button>
            </div>
          </div>
          <div className="line wrap">
            <small className="grow">
              {!applied ? '待加载　·　' : changed ? '更改待加载　·　' : ''}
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
                  draggable={!loading}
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
                  <button className="icon" disabled={i === 0} title="上移" onClick={() => reorder(i, i - 1)}>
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
                      update(current.items.map((a) => (a.id === row.id ? { ...a, enabled: !a.enabled } : a)))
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
          选择或编辑播放集后，点击「加载该播放集」使配置生效。「启动播放集」会同时打开工作台。
          已启用的 Mod 按顺序处理输入，可共享前序结果。排在最前面的模型优先作为默认模型。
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
      </fieldset>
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
