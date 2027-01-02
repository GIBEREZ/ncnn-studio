import { useEffect, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import {
  AppWindow,
  ArrowUpRight,
  Boxes,
  ChevronDown,
  List,
  ListCollapse,
  MessageSquare,
  PackageOpen,
  PanelsTopLeft,
  Plus,
  Search,
  TriangleAlert,
  X,
  type LucideIcon
} from 'lucide-react'
import { maxPlaysetItems, type Playset, type State } from '../../protocol'
import { go, mode, perform, size } from './ui'
import './playset-picker.css'

type Item = {
  id: string
  name: string
  kind: 'Mod' | '模型'
  about: string
  date: number
  icon: LucideIcon
  warning?: string
}
const icons = { window: AppWindow, workspace: PanelsTopLeft, chat: MessageSquare }
const byName = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })

export function useInstalledItems(s: State) {
  const [sizes, setSizes] = useState<Record<string, number | null>>({})
  const versions = s.apps
    .filter((app) => app.current)
    .map((app) => app.hash)
    .join(',')
  useEffect(() => {
    let active = true
    void perform<typeof sizes>('playsetPackageSizes').then((result) => {
      if (active && result) setSizes(result)
    })
    return () => {
      active = false
    }
  }, [versions, s.modelDir])
  const items = new Map<string, Item>()
  for (const { workshopId: id, current, meta, date, enabled } of s.apps) {
    if (!current || !id) continue
    items.set(id, {
      id,
      name: meta.name,
      kind: 'Mod',
      about: [
        meta.author,
        'v' + meta.version,
        mode[meta.mode],
        sizes[id] != null && '应用包 ' + size(sizes[id])
      ]
        .filter(Boolean)
        .join(' · '),
      date,
      icon: icons[meta.mode],
      warning: !enabled ? '已全局停用' : sizes[id] === null ? '应用包缺失' : undefined
    })
  }
  for (const { workshopId: id, name, bytes, date } of s.models) {
    if (!id) continue
    items.set(id, { id, name, kind: '模型', about: 'ncnn · ' + size(bytes), date, icon: Boxes })
  }
  return items
}

export function ListViews({
  compact,
  setCompact
}: {
  compact: boolean
  setCompact: (value: boolean) => void
}) {
  return (
    <div className="setViews" role="group" aria-label="列表视图">
      <button className="icon" aria-pressed={!compact} title="缩略图列表" onClick={() => setCompact(false)}>
        <ListCollapse />
      </button>
      <button className="icon" aria-pressed={compact} title="紧凑列表" onClick={() => setCompact(true)}>
        <List />
      </button>
    </div>
  )
}

export function ItemThumbnail({ item }: { item?: Item }) {
  const Icon = item?.icon || PackageOpen
  return (
    <span className="setThumb" aria-hidden="true">
      <Icon />
    </span>
  )
}

type PickerProps = {
  current: Playset
  entries: Map<string, Item>
  save: (set: Playset) => Promise<boolean>
}

export function PlaysetPicker({ current, entries, save }: PickerProps) {
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  async function add(ids: string[]) {
    setSaving(true)
    try {
      const items = [...current.items, ...ids.map((id) => ({ id, enabled: true }))]
      if (await save({ ...current, items })) setOpen(false)
    } finally {
      setSaving(false)
    }
  }
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(value) => {
        if (!saving) setOpen(value)
      }}
    >
      <Dialog.Trigger asChild>
        <button className="primary addToSet">
          <Plus />
          添加 Mod 或模型
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="modal setPicker">
          <PickerContent current={current} entries={entries} add={add} saving={saving} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

type ContentProps = Pick<PickerProps, 'current' | 'entries'> & {
  add: (ids: string[]) => Promise<void>
  saving: boolean
}

function PickerContent({ current, entries, add, saving }: ContentProps) {
  const items = [...entries.values()]
  const mods = items.filter((item) => item.kind === 'Mod')
  const models = items.filter((item) => item.kind === '模型')
  const [kind, setKind] = useState<Item['kind']>(mods.length || !models.length ? 'Mod' : '模型')
  const [query, search] = useState('')
  const [sort, setSort] = useState('asc')
  const [compact, setCompact] = useState(false)
  const [picks, select] = useState<string[]>([])
  const existing = new Set(current.items.map((row) => row.id))
  function unavailable(item: Item) {
    if (existing.has(item.id)) return '已在播放集'
    return item.warning || ''
  }
  const keyword = query.trim().toLowerCase()
  const visible = (kind === 'Mod' ? mods : models)
    .filter((item) => (item.name + ' ' + item.about).toLowerCase().includes(keyword))
    .sort((a, b) =>
      sort === 'recent' ? b.date - a.date : byName.compare(a.name, b.name) * (sort === 'asc' ? 1 : -1)
    )

  // Keep the order of selection across searches, view changes and category switches.
  const selected = picks.filter((id) => {
    const item = entries.get(id)
    return item && !unavailable(item)
  })
  const checked = new Set(selected)
  const room = maxPlaysetItems - existing.size - selected.length
  const available = visible.filter((item) => !unavailable(item)).map((item) => item.id)
  const unselected = available.filter((id) => !checked.has(id))
  const clear = unselected.length === 0 || room === 0
  function toggleVisible() {
    if (clear) {
      const ids = new Set(available)
      select(selected.filter((id) => !ids.has(id)))
    } else select([...selected, ...unselected.slice(0, room)])
  }
  function changeKind(value: Item['kind']) {
    if (kind !== value) {
      setKind(value)
      search('')
    }
  }

  return (
    <>
      <header>
        <Dialog.Title title={current.name}>
          将{kind === 'Mod' ? ' Mod ' : '模型'}添加到「{current.name}」
        </Dialog.Title>
        <label className="pick setSort">
          <select aria-label="排序依据" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="asc">名称 A–Z</option>
            <option value="desc">名称 Z–A</option>
            <option value="recent">最近安装</option>
          </select>
          <ChevronDown />
        </label>
        <label className="filter">
          <Search />
          <input
            type="search"
            aria-label="搜索已安装的内容"
            value={query}
            onChange={(e) => search(e.target.value)}
            placeholder={kind === 'Mod' ? '搜索名称或作者' : '搜索模型名称'}
          />
        </label>
        <ListViews compact={compact} setCompact={setCompact} />
        <Dialog.Close className="icon" title="关闭" disabled={saving}>
          <X />
        </Dialog.Close>
      </header>

      <div className="setCategories">
        <button aria-pressed={kind === 'Mod'} onClick={() => changeKind('Mod')}>
          已安装的 Mod <small>{mods.length}</small>
        </button>
        <button aria-pressed={kind === '模型'} onClick={() => changeKind('模型')}>
          本地模型 <small>{models.length}</small>
        </button>
        <button
          className="link"
          onClick={toggleVisible}
          disabled={saving || !available.length || (room === 0 && available.length === unselected.length)}
        >
          {clear && available.length > unselected.length
            ? '取消全选'
            : room && room < unselected.length
              ? '选择前 ' + room + ' 项'
              : '全选'}
        </button>
      </div>

      <div
        key={kind + ':' + query + ':' + sort}
        className="setCandidates"
        data-compact={compact}
        role="group"
        aria-label={kind === 'Mod' ? '已安装的 Mod' : '本地模型'}
      >
        {visible.map((item) => {
          const reason = unavailable(item)
          const picked = checked.has(item.id)
          return (
            <label key={item.id} className="setCandidate" data-selected={picked}>
              {!compact && <ItemThumbnail item={item} />}
              <span className="grow">
                <strong title={item.name + ' · #' + item.id}>{item.name}</strong>
                <small title={item.about}>{item.about}</small>
              </span>
              {reason && (
                <small className="setReason">
                  {!existing.has(item.id) && <TriangleAlert />}
                  {reason}
                </small>
              )}
              <input
                type="checkbox"
                aria-label={item.name}
                disabled={saving || !!reason || (!picked && !room)}
                checked={picked || existing.has(item.id)}
                onChange={() =>
                  select(picked ? selected.filter((id) => id !== item.id) : [...selected, item.id])
                }
              />
            </label>
          )
        })}
        {!visible.length && (
          <div className="setPickerEmpty">
            {keyword ? <Search /> : <PackageOpen />}
            <h3>{keyword ? '没有匹配的结果' : kind === 'Mod' ? '还没有安装 Mod' : '还没有导入模型'}</h3>
            {keyword ? (
              <button className="link" onClick={() => search('')}>
                清空搜索
              </button>
            ) : (
              <p>
                {kind === 'Mod'
                  ? '在创意工坊载入项目或导入应用包后，就能在这里选择。'
                  : '在模型库中导入本地模型后，就能在这里选择。'}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="setPickerFooter">
        <button className="primary" disabled={!selected.length || saving} onClick={() => add(selected)}>
          <Plus />
          {saving ? '正在添加' : '添加到播放集'}
        </button>
        <Dialog.Close className="link" disabled={saving}>
          取消
        </Dialog.Close>
        <Dialog.Description aria-live="polite" className="grow">
          已选 {selected.length} 项
          {room === 0 ? ' · 已达 ' + maxPlaysetItems + ' 项上限' : ' · 按勾选顺序追加'}
        </Dialog.Description>
        <button className="btn" disabled={saving} onClick={() => go(kind === 'Mod' ? '创意工坊' : '模型库')}>
          {kind === 'Mod' ? '浏览 Mod' : '浏览模型'}
          <ArrowUpRight />
        </button>
      </div>
    </>
  )
}
