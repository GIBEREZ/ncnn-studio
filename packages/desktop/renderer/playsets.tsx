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
  Search,
  TriangleAlert,
  Pencil
} from 'lucide-react'
import { type Playset } from '../../protocol'
import { defaultSet, resolveSet } from '../../protocol/playsets'
import { PlaysetPicker, ItemThumbnail, ListViews, useInstalledItems } from './playset-picker'
import { Modal, perform, refresh, start, toast, useUI } from './ui'
import './playsets.css'

type Row = Playset['items'][number]
export function Playsets() {
  const { s } = useUI()
  const { loadedSet } = s
  const [selected, choose] = useState(''),
    [editing, edit] = useState<Playset>()
  const [drag, move] = useState(-1),
    [loading, busy] = useState<'loadSet' | 'launchSet'>()
  const current =
    s.playsets.find((x) => x.id === selected) ?? s.playsets.find((x) => x.id === loadedSet.id) ?? loadedSet
  const builtin = current.id === defaultSet.id
  const applied = current.id === loadedSet.id
  const changed =
    applied &&
    (current.items.length !== loadedSet.items.length ||
      current.items.some(
        (item, i) => item.id !== loadedSet.items[i].id || item.enabled !== loadedSet.items[i].enabled
      ))
  const [compact, setCompact] = useState(false)
  const [query, search] = useState('')
  const keyword = query.trim().toLowerCase()
  const entries = useInstalledItems(s)
  const name = (id: string) => entries.get(id)?.name || '#' + id
  const plan = resolveSet(current, s.apps, s.models)
  const rows = current.items.map((row, i) => ({ row, i, item: entries.get(row.id) }))
  const modCount = rows.filter(({ item }) => item?.kind === 'Mod').length
  const modelCount = rows.filter(({ item }) => item?.kind === '模型').length
  const visible = rows.filter(
    ({ row, item }) =>
      !keyword ||
      (item ? item.name + ' ' + item.about : '未安装的作品 #' + row.id).toLowerCase().includes(keyword)
  )

  function changeSet(id: string) {
    choose(id)
    search('')
    move(-1)
  }
  async function exportSet() {
    if (await perform('exportSet', current.id))
      toast('已导出 ' + current.items.length + ' 项配置及开关状态，不含 Mod 文件和模型权重')
  }
  function toggleAll(enabled: boolean) {
    const ids = new Set(visible.map(({ row }) => row.id))
    void update(current.items.map((row) => (ids.has(row.id) ? { ...row, enabled } : row)))
  }
  const save = async (p: Playset) => {
    if (!(await perform('saveSet', p))) return false
    if (p.id !== current.id || p.items.length > current.items.length) changeSet(p.id)
    edit(undefined)
    await refresh()
    return true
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
      <fieldset className="setManager" disabled={!!loading} aria-busy={!!loading}>
        <section className="setHead">
          <div className="line setControls">
            <select
              className="setChoice"
              aria-label="当前播放集"
              value={current.id}
              onChange={(e) => changeSet(e.target.value)}
            >
              {s.playsets.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.name}
                  {p.id === loadedSet.id ? ' · 已加载' : ''}
                </option>
              ))}
            </select>
            <div className="actions setManagement">
              <button className="icon" disabled={builtin} title="重命名" onClick={() => edit(current)}>
                <Pencil />
              </button>
              <button className="icon" title="复制播放集" onClick={() => create(current)}>
                <Copy />
              </button>
              <button
                className="icon"
                title="删除播放集"
                disabled={builtin}
                onClick={async () => {
                  if (await perform('deleteSet', current.id)) changeSet('')
                }}
              >
                <Trash2 />
              </button>
            </div>
            <div className="actions setActions">
              <button
                className="btn"
                title="导入播放集"
                onClick={async () => {
                  const p = await perform<Playset>('importSet')
                  if (p) changeSet(p.id)
                }}
              >
                <FileUp />
                <span>导入</span>
              </button>
              <button className="btn" title="导出播放集" onClick={exportSet}>
                <Download />
                <span>导出清单</span>
              </button>
              <button className="btn" title="新建播放集" onClick={() => create()}>
                <Plus />
                <span>新建播放集</span>
              </button>
              <PlaysetPicker key={current.id} current={current} entries={entries} save={save} />
            </div>
          </div>
          <div className="line setOverview">
            <span className="setCount">{modCount} 个 Mod</span>
            <span className="setCount">{modelCount} 个模型</span>
            <small>
              已启用 {plan.order.length} / {current.items.length}
            </small>
            <label className="filter">
              <Search />
              <input
                type="search"
                placeholder="搜索播放集内容"
                aria-label="搜索播放集内容"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            <ListViews compact={compact} setCompact={setCompact} />
          </div>
          <div className="line setPriority">
            <GripVertical />
            <small className="grow">
              {keyword ? '找到 ' + visible.length + ' 项 · 按加载顺序显示' : '自定义加载顺序 · 第一位优先'}
            </small>
            <button
              className="link"
              disabled={!visible.some(({ row }) => !row.enabled)}
              onClick={() => toggleAll(true)}
            >
              {keyword ? '启用匹配项' : '启用全部'}
            </button>
            <button
              className="link"
              disabled={!visible.some(({ row }) => row.enabled)}
              onClick={() => toggleAll(false)}
            >
              {keyword ? '关闭匹配项' : '关闭全部'}
            </button>
          </div>
        </section>
        <div className="setFlow" key={current.id}>
          {plan.issues.length > 0 && <p className="setNotice">{plan.issues.join(' · ')}</p>}
          <div className="setList" data-compact={compact}>
            {visible.map(({ row, i, item }) => {
              const wins = plan.collisions.some((c) => c.owner === row.id)
              const hidden = plan.collisions.filter((c) => c.hidden === row.id)
              const warning =
                item?.warning ||
                (!item
                  ? '请先安装该作品'
                  : hidden.map((c) => c.key + ' 由「' + name(c.owner) + '」提供').join(' · '))
              return (
                <div
                  key={row.id}
                  draggable={!loading && !keyword}
                  onDragStart={(e) => {
                    move(i)
                    e.dataTransfer.effectAllowed = 'move'
                    e.dataTransfer.setData('text/plain', row.id)
                  }}
                  onDragOver={(e) => {
                    if (drag !== -1) e.preventDefault()
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    reorder(drag, i)
                    move(-1)
                  }}
                  onDragEnd={() => move(-1)}
                  className={'setRow ' + (!row.enabled ? 'dim' : '')}
                >
                  <span className="setIndex" title="加载顺序">
                    {i + 1}
                  </span>
                  {!compact && <ItemThumbnail item={item} />}
                  <div className="grow setItemInfo">
                    <div className="setName">
                      <h3 title={item?.name}>{item?.name || '未安装的作品'}</h3>
                      {wins && <em>优先</em>}
                      {warning && (
                        <span title={warning} className="setWarning">
                          <TriangleAlert />
                          {item?.warning || (item ? '有覆盖' : '缺失')}
                        </span>
                      )}
                    </div>
                    <small title={item ? item.about + ' · #' + row.id : undefined}>
                      {item ? item.about : '#' + row.id}
                    </small>
                  </div>
                  <div className="actions setRowTools">
                    <button
                      className="icon"
                      disabled={!!keyword || i === 0}
                      title="上移"
                      onClick={() => reorder(i, i - 1)}
                    >
                      <ChevronUp />
                    </button>
                    <button
                      className="icon"
                      disabled={!!keyword || i === current.items.length - 1}
                      title="下移"
                      onClick={() => reorder(i, i + 1)}
                    >
                      <ChevronDown />
                    </button>
                    <button
                      className="icon"
                      title="移出播放集"
                      onClick={() => update(current.items.filter((entry) => entry.id !== row.id))}
                    >
                      <Trash2 />
                    </button>
                  </div>
                  <button
                    className="setToggle"
                    role="switch"
                    aria-label={item?.name || row.id}
                    aria-checked={row.enabled}
                    onClick={() =>
                      update(current.items.map((a) => (a.id === row.id ? { ...a, enabled: !a.enabled } : a)))
                    }
                  >
                    {row.enabled ? '已启用' : '已关闭'}
                    <i aria-hidden="true" />
                  </button>
                </div>
              )
            })}
          </div>
          {!visible.length && (
            <div className="setPickerEmpty">
              {keyword ? <Search /> : <Layers3 />}
              <h3>{keyword ? '没有匹配的项目' : '播放集还是空的'}</h3>
              {keyword ? (
                <button className="link" onClick={() => search('')}>
                  清空搜索
                </button>
              ) : (
                <p>点击右上方「添加 Mod 或模型」，勾选已安装的内容。</p>
              )}
            </div>
          )}
          {plan.collisions.length > 0 && !keyword && (
            <section className="setConflicts">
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
        </div>
        <div className="setFooter line">
          <div className="line setStatus grow" role="status">
            <CircleCheck />
            <span>当前已加载</span>
            <strong title={loadedSet.name}>{loadedSet.name}</strong>
            {(!applied || changed) && <small>{applied ? '更改待加载' : '待加载'}</small>}
          </div>
          <button className="icon" title="打开统一内容目录" onClick={() => perform('folder', 'models')}>
            <FolderOpen />
          </button>
          <button
            className="btn"
            disabled={!!plan.issues.length}
            onClick={() => load('loadSet')}
            title="应用所选配置，留在播放集页面"
          >
            <Layers3 />
            {loading === 'loadSet' ? '正在加载' : '加载该播放集'}
          </button>
          <button
            className="primary"
            disabled={!!plan.issues.length}
            onClick={() => load('launchSet')}
            title="加载所选配置并进入工作台"
          >
            <Play />
            {loading === 'launchSet' ? '正在启动' : '启动播放集'}
          </button>
        </div>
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
    </>
  )
}
