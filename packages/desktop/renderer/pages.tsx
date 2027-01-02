import { PortEditor } from './blueprint-ports'
import { SdkPackages } from './sdk-packages'
import { useState, useEffect } from 'react'
import {
  ArrowRight,
  Plus,
  Trash2,
  FolderOpen,
  Cpu,
  PackageOpen,
  RefreshCw,
  ChevronRight,
  Box,
  Boxes,
  ListChecks,
  Square,
  ChevronsUp,
  Play,
  Download,
  PackagePlus,
  Sun,
  Moon,
  Monitor,
  Check,
  ArrowUpRight,
  Layers3,
  FileText,
  Workflow
} from 'lucide-react'
import {
  useUI,
  perform,
  Title,
  Filter,
  Empty,
  update,
  configure,
  DeviceForm,
  toast,
  start,
  go,
  openApp,
  importModel,
  formatDate,
  size,
  mode,
  Modal,
  Pick
} from './ui'
import {
  type Manifest,
  manifest,
  type Extension,
  type Project,
  taskActive,
  backends,
  permissionNames,
  draft
} from '../../protocol'

export function Models() {
  const { s } = useUI()
  const [query, setQ] = useState('')
  const list = s.models.filter((m) =>
    (m.name + m.id + m.workshopId).toLowerCase().includes(query.toLowerCase())
  )
  return (
    <>
      <Title
        title="模型库"
        sub={s.models.length + ' 个模型 · ' + size(s.models.reduce((n, m) => n + m.bytes, 0))}
      >
        <button className="btn" title="打开模型目录" onClick={() => perform('folder', 'models')}>
          <FolderOpen />
        </button>
        <button className="primary" onClick={importModel}>
          <Plus />
          导入模型
        </button>
      </Title>
      <Filter value={query} change={setQ} placeholder="查找名称或模型 ID" />
      {!list.length ? (
        <Empty
          icon={Boxes}
          title={query ? '未找到匹配模型' : '添加你的第一个模型'}
          sub="选取 NCNN 文本 .param 文件和 .bin 权重。不同应用可以共享同一份模型。"
        />
      ) : (
        list.map((m) => (
          <div key={m.id} className="card">
            <div className="line">
              <span className="tile">
                <Box />
              </span>
              <div className="grow">
                <h3>
                  {m.name} {s.settings.model === m.id && <em>已选中</em>}
                </h3>
                <small>
                  #{m.workshopId} · {m.cloud ? '声明 ID' : '离线 ID'} · {m.id} · {size(m.bytes)} ·{' '}
                  {formatDate(m.date)}
                </small>
              </div>
              <button
                className="btn"
                onClick={async () => {
                  await configure({ model: m.id })
                  start()
                }}
              >
                使用模型 <ArrowRight />
              </button>
              <button className="icon" title="移除模型" onClick={() => perform('removeModel', m.id)}>
                <Trash2 />
              </button>
            </div>
            <details>
              <summary>输入 / 输出与校验信息</summary>
              <p>
                输入　{m.inputs.join('，')}
                <br />
                输出　{m.outputs.join('，')}
              </p>
              <code>
                {m.directory}
                <br />
                {m.hash}
              </code>
            </details>
          </div>
        ))
      )}
    </>
  )
}
import { ModelManager } from './model-manager'
import { h3Id } from '../../protocol/h3'
type Catalog = {
  example?: boolean
  local?: boolean
  workshopId?: string
  name: string
  meta?: Manifest
  hash?: string
  error?: string
}
const licenseName = (meta: Manifest) => meta.license?.trim() || '未声明许可'

export function Workshop({ mine = false }: { mine?: boolean }) {
  const { s } = useUI()
  const [list, set] = useState<Catalog[]>([]),
    [q, filter] = useState(''),
    [item, select] = useState<Extension>()
  const [tab, setTab] = useState(0)
  const [managed, manage] = useState<{ id: string; name: string }>()
  const [pulling, working] = useState(false)
  async function obtain() {
    working(true)
    try {
      if (await perform('installExample')) toast('MiniMax H3 Vulkan 已启用')
    } finally {
      working(false)
    }
  }
  const reload = () => void perform<Catalog[]>('catalog').then((r) => set(r || []))
  useEffect(reload, [s.apps])
  const match = (m: Manifest, number?: string) =>
    (m.name + m.id + m.author + m.description + (number || '')).toLowerCase().includes(q.toLowerCase()) &&
    (!tab || Object.values(mode)[tab - 1] === mode[m.mode])
  const rows = s.apps.filter(
    (a) =>
      match(a.meta, a.workshopId) && (a.current || !s.apps.some((b) => b.current && b.meta.id === a.meta.id))
  )
  const catalog = list.filter((l) => !l.meta || match(l.meta, l.workshopId))
  const details =
    item &&
    s.apps
      .filter((a) => a.meta.id === item.meta.id)
      .sort((a, b) => b.meta.version.localeCompare(a.meta.version, 'en', { numeric: true }))
  return (
    <>
      <Title
        title={mine ? '我的应用' : '创意工坊'}
        sub={mine ? '管理本机安装、权限和历史版本' : '离线工坊 · 可载入本地项目，拉取官方示例时才会联网'}
      >
        {!mine && (
          <>
            <button className="icon" title="刷新目录" onClick={reload}>
              <RefreshCw />
            </button>
            <button className="btn" onClick={() => perform('folder', 'workshop')}>
              <FolderOpen />
              作品目录
            </button>
          </>
        )}
        <button className="btn" onClick={() => perform('loadProject', undefined, '项目已载入')}>
          <FolderOpen />
          载入项目
        </button>
        <button className="primary" onClick={() => perform('import')}>
          <Plus />
          导入应用包
        </button>
      </Title>
      <div className="line wrap">
        <div className="tabs">
          {['全部', ...Object.values(mode)].map((t, i) => (
            <button className={tab === i ? 'on' : ''} key={t} onClick={() => setTab(i)}>
              {t}
            </button>
          ))}
        </div>
        <Filter value={q} change={filter} placeholder="搜索应用、作者" />
      </div>
      {!(mine ? rows : catalog).length ? (
        <Empty
          icon={PackageOpen}
          title={q || tab ? '暂无匹配的作品' : mine ? '还没有安装应用' : '工坊里还没有作品'}
          sub={
            mine
              ? '从创意工坊订阅，或从本地文件导入 .napp 应用包。'
              : '把 .napp 放入作品目录后刷新，或在开发者中心创建并发布你的应用。'
          }
        >
          <button className="btn" onClick={() => go(mine ? '创意工坊' : '开发者中心')}>
            {mine ? '浏览工坊' : '创建作品'}
            <ArrowRight />
          </button>
        </Empty>
      ) : (
        <div className="gridcards">
          {(mine ? rows : catalog).map((a) => {
            const example = a.meta?.id === h3Id ? list.find((x) => x.example) : undefined
            const m = example?.meta ?? a.meta
            if (!m)
              return (
                <div key={(a as Catalog).name} className="card danger">
                  {(a as Catalog).name} · 无效包
                </div>
              )
            const license = licenseName(m)
            const cur = s.apps.find((b) => b.current && b.meta.id === m.id)
            const same = cur && cur.hash === (example?.hash ?? a.hash)
            const available = same && cur.enabled
            const missing = m.models.filter(
              (id) => !s.models.some((model) => model.id === id || model.workshopId === id)
            )
            return (
              <div key={a.hash} className="card feature">
                <div className="line">
                  <span className="tile">
                    <Layers3 />
                  </span>
                  <div>
                    <h3>{m.name}</h3>
                    <small className="mod-meta">
                      <span>
                        {m.author} · v{m.version}
                      </span>
                      <bdi className="mod-license" title={'Mod 许可证 · ' + license}>
                        {license}
                      </bdi>
                    </small>
                  </div>
                </div>
                <p>{m.description || m.id}</p>
                <small>
                  #{a.workshopId} · {example ? 'Studio 官方示例' : m.workshopId ? '声明 ID' : '离线 ID'}
                </small>
                {m.companion && <small>独立桌宠 · 拖动移动，右键管理</small>}
                {missing.length > 0 && <small className="danger">缺少模型 {missing.join(', ')}</small>}
                <div className="line wrap example-footer">
                  {a.workshopId && (
                    <button
                      className="btn compact"
                      onClick={() => manage({ id: a.workshopId!, name: m.name })}
                    >
                      模型管理
                    </button>
                  )}
                  <span className="grow" />
                  {mine && (
                    <button className="btn compact" onClick={() => select(a as Extension)}>
                      管理
                    </button>
                  )}
                  {example && !available ? (
                    pulling ? (
                      <button className="btn compact" onClick={() => perform('stopExample')}>
                        取消拉取
                      </button>
                    ) : (
                      <button className="primary compact" onClick={obtain}>
                        {example.local ? <FolderOpen /> : <Download />}
                        {example.local ? (same ? '启用' : '载入项目') : '拉取项目'}
                      </button>
                    )
                  ) : available ? (
                    <button className="primary compact" onClick={() => openApp(cur)}>
                      打开
                      <ArrowUpRight />
                    </button>
                  ) : (
                    <button
                      className="btn compact"
                      onClick={() =>
                        mine ? perform('subscribe', a.hash) : perform('localInstall', (a as Catalog).name)
                      }
                    >
                      {mine ? '启用' : cur && !same ? '切换版本' : '订阅'}
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
      {managed && <ModelManager {...managed} close={() => manage(undefined)} />}
      {item && (
        <Modal title={item.meta.name} close={() => select(undefined)}>
          <p>
            {item.meta.id} · {item.meta.author} · {licenseName(item.meta)}
          </p>
          {details?.map((v) => (
            <div className="card" key={v.hash}>
              <h3>
                v{v.meta.version} {v.current && <em>{v.enabled ? '使用中' : '已停用'}</em>}
              </h3>
              <p>权限　{v.meta.permissions.map((p) => permissionNames[p]).join(' / ') || '无额外权限'}</p>
              <code>{v.hash}</code>
              <div className="actions wrap">
                <button
                  className="btn compact"
                  onClick={() => perform(v.enabled ? 'disable' : 'subscribe', v.hash)}
                >
                  {v.enabled ? '停用' : v.current ? '启用' : '回退到此版本'}
                </button>
                <button className="btn compact" onClick={() => perform('projectFolder', v.hash)}>
                  <FolderOpen />
                  项目目录
                </button>
                <button className="btn compact" onClick={() => perform('exportApp', v.hash)}>
                  导出
                </button>
                {v.meta.models.length > 0 && (
                  <button className="btn compact" onClick={() => perform('bundle', v.hash, '已导出完整作品')}>
                    连同模型导出
                  </button>
                )}
                <button
                  className="btn compact"
                  onClick={async () => {
                    const p = await perform<Project>('edit', v.hash)
                    if (p) {
                      await perform('saveDraft', p)
                      go('开发者中心')
                    }
                  }}
                >
                  查看源码
                </button>
                <button
                  className="icon danger"
                  title="卸载"
                  onClick={async () => {
                    await perform('remove', v.hash)
                    select(undefined)
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            </div>
          ))}
        </Modal>
      )}
    </>
  )
}
export function Environments() {
  const { s, loading, log } = useUI()
  const run = async (op: string, id?: string) => {
    update({ loading: '正在检查推理环境', log: '' })
    try {
      await perform(op, id)
    } finally {
      update({ loading: '' })
    }
  }
  return (
    <>
      <Title title="推理环境" sub="默认使用内置 CPU，可下载 Vulkan 预编译包或添加本地 SDK。">
        <button className="btn" disabled={!!loading} onClick={() => run('attach')}>
          接入适配器
        </button>
        <button className="btn" disabled={!!loading} onClick={() => run('environment')}>
          <Plus />
          添加本地 SDK
        </button>
        <SdkPackages disabled={!!loading} />
      </Title>
      <section className="card">
        <DeviceForm />
      </section>
      <div className="label">已配置环境</div>
      {s.envs.map((e) => (
        <section key={e.id} className="card">
          <div className="line wrap">
            <span className="tile">
              <Cpu />
            </span>
            <div className="grow">
              <h3>
                {e.name}
                {s.settings.env === e.id && <em>默认</em>}
              </h3>
              <small>{e.root || '随软件安装 · 无需额外编译'}</small>
            </div>
            <button className="btn compact" disabled={!!loading} onClick={() => run('check', e.id)}>
              自检
            </button>
            {e.root && (
              <>
                {!e.id.startsWith('abi1-') && (
                  <button className="btn compact" disabled={!!loading} onClick={() => run('rebuild', e.id)}>
                    重新构建
                  </button>
                )}
                <button className="icon" title="移除环境" onClick={() => perform('removeEnv', e.id)}>
                  <Trash2 />
                </button>
              </>
            )}
          </div>
          {e.devices.map((d, i) => (
            <div key={i} className="device">
              <span className={d.check ? 'danger' : 'good'}>
                {d.check ? '×' : '✓'} {backends[d.backend]}
              </span>
              <span className="grow">
                {d.name} {d.check}
              </span>
              <button
                disabled={!!d.check}
                className="link"
                onClick={() => configure({ env: e.id, device: i, precision: 0 })}
              >
                {s.settings.env === e.id && s.settings.device === i ? '当前设备' : '设为默认'}
              </button>
            </div>
          ))}
        </section>
      ))}
      {log && (
        <details open className="card">
          <summary>构建与自检日志</summary>
          <pre>{log}</pre>
        </details>
      )}
      <p>
        选择安装目录时应包含 include 和 lib/cmake/ncnn。静态库首次接入需要 CMake、Visual Studio C++
        和对应后端依赖。
      </p>
    </>
  )
}
export function Queue({ show }: { show: (id: string) => void }) {
  const { s } = useUI(),
    [tab, set] = useState(0)
  const entries = s.entries.filter(
    (e) =>
      !tab || (tab === 1 ? taskActive(e.status) : tab === 2 ? e.status === '已完成' : e.status === '失败')
  )
  return (
    <>
      <Title title="任务列表" sub="每个设备按队列运行。同一会话的任务会依次执行。">
        <button className="btn" onClick={() => perform('free', null, '已释放推理进程')}>
          释放空闲模型
        </button>
      </Title>
      <div className="tabs">
        {['全部', '运行中', '已完成', '失败'].map((label, i) => (
          <button key={i} className={i === tab ? 'on' : ''} onClick={() => set(i)}>
            {label}
          </button>
        ))}
      </div>
      {!entries.length ? (
        <Empty icon={ListChecks} title="暂无任务" sub="从工作台提交的任务会显示在这里。" />
      ) : (
        entries.map((e) => (
          <div className="card line wrap" key={e.id}>
            <span className="tile">
              <ListChecks />
            </span>
            <div className="grow">
              <h3>
                {e.app} <em>{e.status}</em>
              </h3>
              <small>
                {formatDate(e.date)}　{e.info} {e.ms !== undefined ? ' · 总计 ' + e.ms + ' ms' : ''}
              </small>
            </div>
            {e.status === '等待中' && (
              <button className="btn compact" onClick={() => perform('priority', e.id)}>
                <ChevronsUp />
                优先
              </button>
            )}
            {taskActive(e.status) && (
              <button className="btn compact" onClick={() => perform('cancel', e.id)}>
                <Square />
                取消
              </button>
            )}
            <button
              className="icon"
              title={e.blueprint ? '查看运行结果' : '查看会话'}
              onClick={() =>
                e.blueprint ? show(e.id) : start(s.sessions.find((t) => t.id === e.session)?.app, e.session)
              }
            >
              <ChevronRight />
            </button>
          </div>
        ))
      )}
    </>
  )
}
export function SettingsPage() {
  const { s } = useUI()
  return (
    <>
      <Title title="设置" sub={'NCNN Studio　' + s.version + '　·　离线版'} />
      <section className="card">
        <h2>外观</h2>
        <div className="themes">
          {(['system', 'light', 'dark'] as const).map((theme, i) => {
            const Icon = [Monitor, Sun, Moon][i]
            return (
              <button
                key={theme}
                className={s.settings.theme === theme ? 'on' : ''}
                onClick={() => configure({ theme })}
              >
                <Icon />
                {['跟随系统', '浅色', '深色'][i]}
              </button>
            )
          })}
        </div>
      </section>
      <section className="card">
        <h2>推理</h2>
        <DeviceForm />
        <div className="line wrap">
          <span className="grow">自动卸载空闲模型</span>
          <Pick
            value={[0, 30, 120, 600].indexOf(s.settings.idle)}
            labels={['用完即释放', '30 秒', '2 分钟', '10 分钟']}
            change={(i) => configure({ idle: [0, 30, 120, 600][i] })}
          />
        </div>
      </section>
      <section className="card">
        <h2>本地存储</h2>
        <p>会话、播放集、媒体和下载的 SDK 默认保存在安装目录的 library 文件夹中。</p>
        <code>{s.root}</code>
        <div className="line wrap">
          <div className="grow">
            <h3>工坊根目录 · 模型与 Mod</h3>
            <small>{s.modelDir}</small>
          </div>
          <button className="btn" onClick={() => perform('modelDir')}>
            选择目录
          </button>
        </div>
        <small>
          每个 mod_数字ID 对应同一 ID 的 model_数字ID 权重目录。切换目录会复制并校验内容，保留原目录。
        </small>
        <div className="actions wrap">
          {['', 'outputs', 'workshop'].map((path, i) => (
            <button className="btn" key={path} onClick={() => perform('folder', path)}>
              <FolderOpen />
              {['数据目录', '图片输出', '作品目录'][i]}
            </button>
          ))}
        </div>
      </section>
    </>
  )
}

export function Developer() {
  const [p, set] = useState<Project>(),
    [tab, pick] = useState(0),
    [sdk, show] = useState('')
  const [confirm, reset] = useState(false)
  const [ports, editPorts] = useState<Manifest>()
  useEffect(() => {
    void perform<Project>('loadDraft').then((d) => set(d || draft))
  }, [])
  const change = (next: Project) => {
    set(next)
    void perform('saveDraft', next)
  }
  if (!p) return null
  const action = async (op: string) => {
    if (!(await perform('validate', p))) return
    if (op === 'test') return start('', undefined, p)
    if (op === 'validate') toast('清单与 TypeScript 语法通过检查')
    else if (await perform(op, p)) toast(op === 'export' ? '应用包已导出' : '已发布到本地工坊')
  }
  return (
    <>
      <Title title="开发者中心" sub="编辑本地草稿，使用受限 SDK 调试和打包。">
        <button
          className="btn"
          onClick={() => {
            try {
              editPorts(manifest.parse(JSON.parse(p.manifest)))
            } catch {
              toast('请先检查 manifest.json 中的清单格式', true)
            }
          }}
        >
          <Workflow />
          蓝图接口
        </button>
        <button className="btn" onClick={() => perform<string>('sdk').then((v) => show(v || ''))}>
          <FileText />
          SDK
        </button>
        <button className="btn" onClick={() => action('export')}>
          <Download />
          导出
        </button>
        <button className="primary" onClick={() => action('publish')}>
          <PackagePlus />
          本地发布
        </button>
      </Title>
      <div className="editor">
        <div className="line">
          {['main.ts', 'manifest.json'].map((t, i) => (
            <button key={i} className={tab === i ? 'on' : ''} onClick={() => pick(i)}>
              {t}
            </button>
          ))}
          <div className="grow" />
          <button title="新建草稿" className="icon" onClick={() => reset(true)}>
            <Plus />
          </button>
        </div>
        <textarea
          spellCheck={false}
          aria-label={tab ? '清单' : 'TypeScript 源码'}
          value={tab ? p.manifest : p.code}
          onChange={(e) => change({ ...p, [tab ? 'manifest' : 'code']: e.target.value })}
        />
        <div className="line">
          <small className="grow">自动保存到本机</small>
          <button className="btn compact" onClick={() => action('validate')}>
            <Check />
            检查
          </button>
          <button className="primary compact" onClick={() => action('test')}>
            <Play />
            调试
          </button>
        </div>
      </div>
      <p>
        清单中 mode 可填 chat、window 或 workspace。用 fields 配置控件，permissions 声明
        inference、image、audio、storage。用 license 填写卡片上显示的 Mod 许可证名称，例如 MIT 或
        Apache-2.0。发布后修改内容需递增 version。
      </p>
      {ports && (
        <PortEditor
          meta={ports}
          close={() => editPorts(undefined)}
          save={(blueprint) => {
            const raw = JSON.parse(p.manifest)
            const text = JSON.stringify({ ...raw, blueprint }, null, 2)
            if (new TextEncoder().encode(text).length > 16384)
              throw Error('清单超过 16 KiB，请减少端口或缩短文本')
            change({ ...p, manifest: text })
            pick(1)
            editPorts(undefined)
          }}
        />
      )}
      {sdk && (
        <Modal title="Studio SDK · v1" wide close={() => show('')}>
          <pre>{sdk}</pre>
        </Modal>
      )}
      {confirm && (
        <Modal title="新建草稿" close={() => reset(false)}>
          <p>将替换当前草稿。需要保留时请先导出应用包。</p>
          <button
            className="primary"
            onClick={() => {
              change(draft)
              reset(false)
            }}
          >
            新建
          </button>
        </Modal>
      )}
    </>
  )
}
