import { app, BrowserWindow, dialog, ipcMain, session, shell, nativeTheme } from 'electron'
import { caption, openWindowMenu, syncCaptions } from './window-bar'
import { join, resolve, basename, extname, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { copyFile, readFile, writeFile, stat, rm, readdir, mkdir, lstat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { blueprint } from '../../protocol/blueprint'
import { resolveSet, findModel, defaultSet, playsetTarget } from '../../protocol/playsets'
import {
  initializeContent,
  appNumber,
  pathFor,
  packagePath,
  relocate,
  localNumber,
  checkIdentity,
  verifyPackage,
  persistPackage
} from './content'
import { bindWeights, h3Library, pickH3, chooseH3Output, liveChunk, outputFile, closeH3 } from './h3'
import { ModelHub } from './model-hub'
import { example, localExample, pullExample, upstream } from './official'
import {
  modId,
  oldH3Hash,
  hasView,
  setupProjects,
  inspectProject,
  placeProject,
  verifyProject,
  h3Folder,
  h3Hash,
  siblingWeights
} from './projects'
import { SdkDownloads } from './sdk-downloads'
import { requestSdk } from './sdk-network'
import { setupVideo } from './video'
import { readMeters, stopMeters } from './meters'
import { prepareLibrary } from './library'
import { Companions } from './companion'
import { AgentService } from './agent'
import { Store, type Installed } from './store'
import { Engines, digest, engineDir } from './runtime'
import { Tasks, compile, activateMod } from './tasks'
import { unpack, pack, parseGraph } from './workshop'
import {
  request,
  permissionNames,
  preferences,
  project,
  taskActive,
  id as modelId,
  playset,
  type Playset,
  workshopNumber
} from '../../protocol'

const html = join(__dirname, '../renderer/index.html')
const dev = (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) || ''
const origin = dev ? new URL(dev).href : pathToFileURL(html).href
const allowed = new Set<number>()
const send = (name: string, value?: string) =>
  BrowserWindow.getAllWindows().forEach((w) => w.webContents.send(name, value))
const notify = () => send('studio:change')
let db: Store, tasks: Tasks, engines: Engines
let rootWindow: BrowserWindow | undefined
let sdkDownloads: SdkDownloads
let pets: Companions | undefined
let agent: AgentService | undefined
let hub: ModelHub
let pulling: AbortController | undefined
let projectWork: ReturnType<typeof pullExample> | undefined
// Multiple windows can request operations concurrently. Keep the content root
// stable while importing, exporting, launching or switching libraries.
let changingLibrary = false
const libraryOps = new Set([
  'modelTransfer',
  'installExample',
  'loadProject',
  'importModel',
  'removeModel',
  'import',
  'subscribe',
  'disable',
  'remove',
  'publish',
  'localInstall',
  'bundle',
  'loadSet',
  'launchSet',
  'modelDir',
  'saveSet',
  'deleteSet',
  'importSet',
  'sdkAttach'
])
const idle = () => {
  if (tasks.active) throw Error('请等待任务结束或先取消任务')
}
const confirm = async (w: BrowserWindow, message: string, detail: string, ok = '继续') =>
  (
    await dialog.showMessageBox(w, {
      type: 'question',
      message,
      detail,
      buttons: ['取消', ok],
      defaultId: 0,
      cancelId: 0
    })
  ).response === 1
function windowFor(extension?: Installed) {
  const mini = extension?.meta.mode === 'window'
  const w = new BrowserWindow({
    title: 'NCNN Studio',
    width: mini ? 820 : 1320,
    height: mini ? 700 : 860,
    minWidth: mini ? 540 : 890,
    minHeight: 595,
    show: false,
    backgroundColor: caption().color,
    titleBarStyle: 'hidden',
    titleBarOverlay: caption(),
    icon: join(engineDir(), 'studio.ico'),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
      devTools: !app.isPackaged
    }
  })
  if (!extension) w.once('closed', () => pets?.close())
  w.setMenu(null)
  const web = w.webContents
  const id = web.id
  allowed.add(id)
  web.setWindowOpenHandler(() => ({ action: 'deny' }))
  web.on('will-navigate', (e) => e.preventDefault())
  web.on('will-attach-webview', (e) => e.preventDefault())
  w.once('closed', () => allowed.delete(id))
  w.once('ready-to-show', () => w.show())
  void w.loadURL(origin + (extension ? '#app=' + encodeURIComponent(extension.meta.id) : ''))
  return w
}
async function select(w: BrowserWindow, title: string, ext: string[]) {
  const d = await dialog.showOpenDialog(w, {
    title,
    properties: [ext.length ? 'openFile' : 'openDirectory'],
    filters: ext.length ? [{ name: title, extensions: ext }] : []
  })
  return d.filePaths[0]
}
async function save(w: BrowserWindow, file: string, bytes: Uint8Array | string) {
  const { filePath } = await dialog.showSaveDialog(w, {
    defaultPath: file,
    filters: [{ name: extname(file).slice(1), extensions: [extname(file).slice(1)] }]
  })
  if (filePath) {
    await writeFile(filePath, bytes)
    return true
  }
  return false
}
async function install(
  w: BrowserWindow,
  pkg: ReturnType<typeof unpack>,
  source?: string,
  projectDir?: string,
  approved = false
) {
  const old = db.list('apps').find((a) => a.meta.id === pkg.meta.id && a.meta.version === pkg.meta.version)
  if (old && old.hash !== pkg.hash) throw Error('同版本已有不同内容，请升级版本号')
  const { meta } = pkg
  if (meta.id === 'studio.h3' && pkg.hash !== h3Hash) throw Error('H3 为保留的应用标识，请使用原版应用包')
  const native = pkg.hash === h3Hash
  if (native && !projectDir) verifyProject(h3Folder(db))
  const weights = native && projectDir ? siblingWeights(projectDir) : undefined
  const num = appNumber(meta)
  checkIdentity(db, num, meta.id, 'app')
  compile(pkg.code)
  const detail = [
    meta.author + ' · ' + meta.id + ' · v' + meta.version,
    '工坊 ID：' + num + (meta.workshopId ? ' （包声明）' : ' （离线）'),
    meta.description,
    ...(meta.companion ? ['独立桌宠窗口 · 加载含此组件的播放集时自动显示，可右键关闭。'] : []),
    ...(projectDir ? ['项目目录 ' + projectDir] : []),
    ...(native
      ? [
          '此项目使用经校验的本地 Vulkan 程序及专用界面。',
          weights ? '关联权重 ' + weights : '请在工作区选择权重目录。'
        ]
      : []),
    '权限：' + (meta.permissions.map((p) => permissionNames[p]).join('、') || '无额外权限'),
    '模型：' + (meta.models.join('、') || '无依赖'),
    'SHA-256 ' + pkg.hash,
    '此包未签名，请核实来源。加入播放集后，同组 Mod 可共享本次输入、会话和显式输出。'
  ].join('\n')
  if (!approved && !(await confirm(w, '启用「' + meta.name + '」？', detail, '订阅并启用'))) return false
  if (source && meta.models.length) await dependencies(w, source, meta.models)
  idle()
  checkIdentity(db, num, meta.id, 'app')
  const item = { ...pkg, workshopId: num, enabled: true, current: true, date: old?.date || Date.now() }
  if (projectDir) await placeProject(db, projectDir, num, native)
  await persistPackage(db.modelDir, item)
  db.select(item, true)
  if (weights) {
    try {
      bindWeights(db, weights)
    } catch {
      /* An incomplete weight set is managed separately. */
    }
  }
  return true
}

async function addModel(w: BrowserWindow) {
  const param = await select(w, '选择 NCNN 文本结构文件', ['param'])
  if (!param) return
  const name = basename(param, '.param')
  const same = join(param, '..', name + '.bin')
  const weights = existsSync(same) ? same : await select(w, '选择模型权重', ['bin'])
  if (!weights) return
  if ((await stat(param)).size > 32 << 20) throw Error('param 超过 32 MiB')
  const graph = parseGraph(await readFile(param, 'utf8'))
  const bytes = (await stat(weights)).size
  const hash = await digest([param, weights])
  const descriptor = join(param, '..', name + '.workshop.json')
  let cloudId: string | undefined
  if (existsSync(descriptor)) {
    if ((await stat(descriptor)).size > 4096) throw Error('工坊 ID 描述文件过大')
    cloudId = workshopNumber.parse(JSON.parse(await readFile(descriptor, 'utf8')).workshopId)
  }
  const previous = db.list('models').find((m) => m.hash === hash && (!cloudId || m.workshopId === cloudId))
  if (previous) {
    db.settingsUpdate({ model: previous.id })
    return previous.id
  }
  let id = modelId.safeParse(name.toLowerCase()).success ? name.toLowerCase() : 'model-' + hash.slice(0, 12)
  const num = cloudId || localNumber('model:' + hash)
  if (db.get('models', id)) id = id.slice(0, 65) + '-' + num
  if (db.get('models', id)) throw Error('存在同名模型，请重命名后重试')
  checkIdentity(db, num, id, 'model')
  if (
    !(await confirm(
      w,
      '导入模型 ' + name + '？',
      [param, weights, '工坊 ID  ' + num + ' · ' + id, '仅导入你信任的模型。文件将复制到本地模型库。'].join(
        '\n'
      ),
      '导入'
    ))
  )
    return
  const directory = pathFor(db.modelDir, num, 'model'),
    base = join(directory, 'model')
  await mkdir(directory, { recursive: true })
  await copyFile(param, base + '.param')
  await copyFile(weights, base + '.bin')
  if ((await digest([base + '.param', base + '.bin'])) !== hash) throw Error('复制期间源文件发生变化')
  db.set('models', id, {
    workshopId: num,
    cloud: !!cloudId,
    directory,
    id,
    name,
    hash,
    bytes,
    date: Date.now(),
    ...graph
  })
  db.settingsUpdate({ model: id })
  return id
}
async function readPackage(path: string) {
  if ((await stat(path)).size > 400000) throw Error('应用包超过上限')
  return unpack(await readFile(path))
}
// Model files are streamed separately. Neither archives nor application code supply paths.
async function bundle(w: BrowserWindow, a: Installed) {
  const folder = await select(w, '选择新建完整作品文件夹的位置', [])
  if (!folder) return false
  const models = a.meta.models.map((id) => {
    const m = findModel(db.list('models'), id)
    if (!m) throw Error('缺少模型 ' + id)
    return { ...m, id }
  })
  const name = a.meta.id + '-' + a.meta.version
  const dest = join(folder, name)
  if (
    !(await confirm(
      w,
      '导出应用及其模型？',
      '请确认有权分享以下模型。\n' + models.map((m) => m.id).join('\n') + '\n\n目标：' + dest,
      '导出'
    ))
  )
    return false
  await mkdir(dest)
  const path = join(dest, name + '.napp')
  const assets = path + '.models'
  await mkdir(assets)
  const sums: Record<string, string> = Object.create(null)
  for (const m of models) {
    const base = join(assets, m.id)
    for (const ext of ['.param', '.bin']) await copyFile(db.modelPath(m) + ext, base + ext)
    if ((await digest([base + '.param', base + '.bin'])) !== m.hash) throw Error('模型校验失败 ' + m.id)
    sums[m.id] = m.hash
  }
  await writeFile(join(assets, 'index.json'), JSON.stringify(sums))
  await writeFile(
    join(assets, 'ids.json'),
    JSON.stringify(Object.fromEntries(models.map((m) => [m.id, { number: m.workshopId, cloud: !!m.cloud }])))
  )
  await writeFile(path, pack({ manifest: JSON.stringify(a.meta), code: a.code }))
  return true
}
async function dependencies(w: BrowserWindow, path: string, ids: string[]) {
  const folder = path + '.models'
  if (!existsSync(folder)) return
  if (!(await lstat(folder)).isDirectory()) throw Error('附带模型目录无效')
  const index = join(folder, 'index.json')
  const indexStat = await lstat(index)
  if (!indexStat.isFile() || indexStat.size > 16384) throw Error('附带模型清单无效')
  const sums = z
    .record(z.union([modelId, workshopNumber]), z.string().regex(/^[a-f0-9]{64}$/))
    .parse(JSON.parse(await readFile(index, 'utf8')))
  const mapping = join(folder, 'ids.json')
  const idsByName: Record<string, { number: string; cloud: boolean }> = Object.create(null)
  if (existsSync(mapping)) {
    const info = await lstat(mapping)
    if (!info.isFile() || info.size > 16384) throw Error('模型 ID 清单无效')
    Object.assign(
      idsByName,
      z
        .record(z.union([modelId, workshopNumber]), z.object({ number: workshopNumber, cloud: z.boolean() }))
        .parse(JSON.parse(await readFile(mapping, 'utf8')))
    )
  }
  const pending = ids.filter((id) => {
    const m = findModel(db.list('models'), id)
    if (!sums[id] || (m && m.hash !== sums[id])) throw Error('模型内容冲突或清单缺失：' + id)
    return !m
  })
  if (!pending.length) return
  if (
    !(await confirm(
      w,
      '信任并导入附带的模型？',
      folder + '\n\n' + pending.join('\n') + '\n\n请仅安装来源可信的模型和权重。',
      '导入模型'
    ))
  )
    throw Error('导入已取消')
  const records: import('../../protocol').Model[] = []
  for (const id of pending) {
    const files = ['.param', '.bin'].map((ext) => join(folder, id + ext))
    const info = await Promise.all(files.map((f) => lstat(f)))
    if (info.some((f) => !f.isFile()) || info[0].size > 32 << 20) throw Error('无效模型文件')
    const hash = await digest(files)
    if (hash !== sums[id]) throw Error('模型内容校验失败：' + id)
    const num =
      idsByName[id]?.number || (workshopNumber.safeParse(id).success ? id : localNumber('model:' + hash))
    if (workshopNumber.safeParse(id).success && num !== id) throw Error('模型 ID 不一致')
    checkIdentity(db, num, id, 'model')
    if (records.some((m) => m.workshopId === num)) throw Error('重复的模型 ID')
    const directory = pathFor(db.modelDir, num, 'model'),
      base = join(directory, 'model')
    await mkdir(directory, { recursive: true })
    await copyFile(files[0], base + '.param')
    await copyFile(files[1], base + '.bin')
    if ((await digest([base + '.param', base + '.bin'])) !== hash) throw Error('模型复制失败')
    records.push({
      workshopId: num,
      cloud: idsByName[id]?.cloud ?? false,
      directory,
      id,
      hash,
      name: id,
      date: Date.now(),
      bytes: info[1].size,
      ...parseGraph(await readFile(base + '.param', 'utf8'))
    })
  }
  db.transaction(() => {
    for (const m of records) db.set('models', m.id, m)
  })
}
const workshop = () => db.modelDir
async function activatePlayset(set: Playset) {
  if (set.id === defaultSet.id && !playsetTarget(set)) return
  const models = db.list('models')
  const resolved = resolveSet(set, db.list('apps'), models)
  if (resolved.issues.length) throw Error(resolved.issues.join('；'))
  for (const m of models) {
    if (
      !resolved.order.includes(m.workshopId!) &&
      !resolved.mods.some((a) => a.meta.models.some((n) => n === m.id || n === m.workshopId))
    )
      continue
    const paths = ['.param', '.bin'].map((ext) => db.modelPath(m) + ext)
    if (!paths.every((path) => existsSync(path))) throw Error('文件丢失：' + m.name)
    if ((await digest(paths)) !== m.hash) throw Error('模型文件已变化，请核实来源后重新导入：' + m.name)
  }
  const signal = AbortSignal.timeout(60000)
  const { order, resources, slots, providers } = resolved
  for (const mod of resolved.mods) {
    await verifyPackage(db.modelDir, mod)
    await activateMod(mod, { id: set.id, order, resources, slots, providers }, signal)
  }
}

async function restorePlayset() {
  try {
    const saved = playset.parse(db.loadedSet)
    if (!db.get('playsets', saved.id)) throw Error('播放集不存在')
    await activatePlayset(saved)
  } catch (error) {
    const reason = error instanceof Error ? error.message.slice(0, 300) : '校验失败'
    db.loadSet(defaultSet, '无法恢复上次的播放集，已切回默认播放集。' + reason)
  }
}

async function command(w: BrowserWindow, op: string, p: unknown) {
  const key = () => z.string().max(130).parse(p)
  const installed = () => {
    const item = db.get('apps', key())
    if (!item) throw Error('找不到此版本')
    return item
  }
  const env = () => {
    const e = db.get('envs', key())
    if (!e) throw Error('找不到环境')
    return e
  }
  switch (op) {
    case 'agent': {
      if (w !== rootWindow || !agent) throw Error('仅主窗口可以管理 Agent')
      return agent.manage(w, p)
    }
    case 'sdkState':
      return sdkDownloads.state()
    case 'sdkRefresh':
      return sdkDownloads.refresh()
    case 'sdkDownload':
      return sdkDownloads.download(p)
    case 'sdkCancel':
      return sdkDownloads.cancel()
    case 'sdkShow':
      return shell.showItemInFolder(sdkDownloads.reveal(p))
    case 'sdkAttach': {
      const file = sdkDownloads.attachable(p)
      idle()
      if (
        !(await confirm(
          w,
          '接入官方 Windows x64 SDK？',
          file.name +
            '\nSHA-256 ' +
            file.sha256 +
            '\n\n将校验并解压 x64 目录，使用本机 CMake 与 Visual Studio 构建适配器并自检。此操作会执行 SDK 配置和原生代码，当前默认设备保持不变。',
          '接入并自检'
        ))
      )
        return false
      idle()
      await sdkDownloads.attach(file.name, async (root) => {
        const tested = await engines.build(root)
        db.set('envs', tested.id, {
          ...tested,
          name:
            'NCNN ' +
            tested.version +
            ' · ' +
            file.name.split('-')[3].split('.')[0].toUpperCase() +
            (file.name.endsWith('-shared.zip') ? ' 动态库' : ' 静态库')
        })
      })
      break
    }
    case 'h3Library':
      return h3Library(db)
    case 'h3Pick':
      return pickH3(db, w, p)
    case 'h3Output': {
      const action = z.enum(['choose', 'open', 'reset']).parse(p)
      if (action === 'choose') return chooseH3Output(db, w)
      if (action === 'reset') {
        db.remove('folders', 'h3-output')
        return true
      }
      const dir = db.h3OutputDir ?? join(db.root, 'outputs')
      if (!(await stat(dir).catch(() => null))?.isDirectory()) throw Error('输出文件夹不可用，请重新选择')
      const error = await shell.openPath(dir)
      if (error) throw Error(error)
      return true
    }
    case 'h3Meters':
      return readMeters(db.root)
    case 'h3Live': {
      const v = z.object({ id: z.string().uuid(), offset: z.number().int().nonnegative() }).strict().parse(p)
      return liveChunk(v.id, v.offset)
    }
    case 'h3Reveal':
    case 'h3Save': {
      const { id, clip } = z
        .object({ id: z.string().uuid(), clip: z.string().uuid().optional() })
        .strict()
        .parse(typeof p === 'string' ? { id: p } : p)
      const { file: source } = await outputFile(db, id, clip)
      if (op === 'h3Reveal') {
        shell.showItemInFolder(source)
        return
      }
      const ext = extname(source).slice(1)
      const { filePath } = await dialog.showSaveDialog(w, {
        defaultPath: basename(source),
        filters: [{ name: ext, extensions: [ext] }]
      })
      if (!filePath) return false
      if (extname(filePath).toLowerCase() !== '.' + ext) throw Error('请保留视频原始扩展名')
      await copyFile(source, filePath)
      return true
    }
    case 'windowMenu':
      return openWindowMenu(w, p)
    case 'state':
      return db.snapshot()
    case 'settings': {
      const s = preferences.parse(p)
      const device = db.get('envs', s.env)?.devices[s.device]
      if (!device || device.check) throw Error('设备不可用')
      if (s.model && !db.get('models', s.model)) throw Error('模型不存在')
      db.settingsUpdate(s)
      if (nativeTheme.themeSource !== s.theme) nativeTheme.themeSource = s.theme
      break
    }
    case 'blueprints':
      return db.list('blueprints')
    case 'saveBlueprint': {
      const graph = blueprint.parse(p)
      if (!db.get('blueprints', graph.id) && db.list('blueprints').length >= 64)
        throw Error('最多保存 64 张蓝图')
      db.set('blueprints', graph.id, graph)
      return true
    }
    case 'deleteBlueprint': {
      const id = z.string().uuid().parse(p)
      if (!(await confirm(w, '删除这张蓝图？', '保留已运行的任务记录和生成文件。', '删除'))) return false
      db.remove('blueprints', id)
      return true
    }
    case 'blueprintAsset': {
      const kind = z.enum(['image', 'audio', 'video']).parse(p)
      const [asset] = await pickH3(db, w, kind, true)
      return asset ? { id: asset.id, name: asset.name } : undefined
    }
    case 'blueprintFolder': {
      if (p === 'choose') return chooseH3Output(db, w, true)
      const { id, open } = z.object({ id: z.string().uuid(), open: z.boolean().optional() }).strict().parse(p)
      const path = db.get('folders', 'video-' + id)
      if (!path) throw Error('请重新选择输出文件夹')
      if (open) {
        const error = await shell.openPath(path)
        if (error) throw Error(error)
      }
      return { id, path }
    }
    case 'runBlueprint': {
      const { graph, image } = z.object({ graph: blueprint, image: request.shape.image }).strict().parse(p)
      return tasks.runBlueprint(graph, image)
    }
    case 'run':
      return tasks.enqueue(request.parse(p))
    case 'cancel':
      tasks.cancel(key())
      break
    case 'priority':
      tasks.prioritize(key())
      break
    case 'attach': {
      const file = await select(w, '选择 ABI 1 适配器', ['dll'])
      if (
        !file ||
        !(await confirm(
          w,
          '允许此适配器执行本机代码？',
          file + '\n\n此 DLL 具有本机程序权限。只接入你信任的 ABI 1 适配器。',
          '加载并自检'
        ))
      )
        return
      const e = await engines.attach(file)
      db.set('envs', e.id, e)
      db.settingsUpdate({ env: e.id, device: e.devices.findIndex((d) => !d.check), precision: 0 })
      break
    }
    case 'environment': {
      const root = await select(w, '选择 NCNN 安装目录', [])
      if (
        !root ||
        !(await confirm(
          w,
          '信任此本地 SDK 并构建适配器？',
          root + '\n\nCMake 配置与动态库可以执行原生代码。请只使用你自己编译或信任的 SDK。',
          '构建并自检'
        ))
      )
        return
      const e = await engines.build(root)
      db.set('envs', e.id, e)
      db.settingsUpdate({ env: e.id, device: e.devices.findIndex((d) => !d.check), precision: 0 })
      break
    }
    case 'check':
    case 'rebuild': {
      idle()
      const e = env()
      if (op === 'rebuild' && (!e.root || !(await confirm(w, '重新构建受信任的 SDK？', e.root, '构建'))))
        return
      const tested = op === 'check' ? await engines.check(e) : await engines.build(e.root, true)
      db.set('envs', tested.id, tested)
      if (e.id === db.settings.env)
        db.settingsUpdate({
          env: tested.id,
          device:
            tested.devices[db.settings.device] && !tested.devices[db.settings.device].check
              ? db.settings.device
              : tested.devices.findIndex((d) => !d.check)
        })
      break
    }
    case 'removeEnv': {
      idle()
      const e = env()
      if (e.id === 'cpu') throw Error('内置环境不能移除')
      if (!(await confirm(w, '移除该环境？', '原始 SDK 将保留。', '移除'))) return
      idle()
      engines.close()
      await rm(join(db.root, 'adapters', e.id, 'ncnn-adapter.dll'), { force: true })
      db.remove('envs', e.id)
      if (e.id === db.settings.env) db.settingsUpdate({ env: 'cpu', device: 0, precision: 0 })
      break
    }
    case 'free':
      idle()
      engines.close()
      break
    case 'importModel':
      return addModel(w)
    case 'removeModel': {
      const model = db.get('models', key())
      if (!model) return
      const deps = db
        .list('apps')
        .filter((a) => a.current && a.meta.models.some((x) => x === model.id || x === model.workshopId))
      if (deps.length) throw Error('以下应用仍需要该模型：' + deps.map((a) => a.meta.name).join('、'))
      if (!(await confirm(w, '移除模型 ' + model.name + '？', '仅删除模型库副本。', '移除'))) return
      idle()
      engines.close()
      db.remove('models', model.id)
      if (db.settings.model === model.id) db.settingsUpdate({ model: '' })
      if (!db.list('models').some((m) => db.modelPath(m) === db.modelPath(model)))
        for (const ext of ['.bin', '.param']) await rm(db.modelPath(model) + ext, { force: true })
      break
    }
    case 'modelSummary':
      return hub.state(p)
    case 'modelOpen': {
      const error = await shell.openPath(await hub.directory(p))
      if (error) throw Error(error)
      return true
    }
    case 'modelTransfer':
      return hub.start(p, () => select(w, '选择模型权重文件夹，保留原文件', []))
    case 'modelPause':
      hub.pause()
      return true
    case 'stopExample':
      pulling?.abort()
      return true
    case 'projectView':
      return hasView(db)
    case 'installExample': {
      idle()
      checkIdentity(db, modId, example.id, 'app')
      const local = localExample(db)
      if (
        !local &&
        !(await confirm(
          w,
          '拉取并启用 MiniMax H3 Vulkan？',
          [
            'Studio 官方示例 · 上游作者 nihui',
            upstream,
            '从 GitHub 下载 20261222 版源码和 Windows x64 程序，约 18 MiB。启用后可在本机运行 Vulkan 推理。',
            '项目位置 ' + h3Folder(db),
            '权重需另行导入或下载。'
          ].join('\n'),
          '拉取并启用'
        ))
      )
        return false
      const ctrl = (pulling = new AbortController())
      try {
        projectWork = pullExample(db, ctrl.signal)
        const pkg = await projectWork
        ctrl.signal.throwIfAborted()
        if (pkg.hash !== h3Hash) throw Error('本地项目版本不同，已保留原项目。请选择完整的官方示例目录。')
        return await install(w, pkg, undefined, h3Folder(db), !local)
      } catch (e) {
        if (ctrl.signal.aborted) return false
        if (!local)
          throw Error('拉取未完成，可重试或从本地载入项目。' + (e instanceof Error ? e.message : ''))
        throw e
      } finally {
        pulling = undefined
        projectWork = undefined
      }
    }
    case 'loadProject': {
      const root = await select(w, '选择 mod_数字ID 项目文件夹', [])
      if (!root) return false
      return install(w, await inspectProject(root), undefined, root)
    }
    case 'projectFolder': {
      const dir = pathFor(db.modelDir, installed().workshopId!, 'mod')
      const error = await shell.openPath(dir)
      if (error) throw Error(error)
      break
    }
    case 'import': {
      const path = await select(w, '导入应用包', ['napp'])
      if (path) return install(w, await readPackage(path), path)
      break
    }
    case 'subscribe':
      return install(w, installed())
    case 'disable': {
      idle()
      const a = installed()
      db.set('apps', a.hash, { ...a, enabled: false })
      break
    }
    case 'remove': {
      const item = installed()
      if (
        !(await confirm(
          w,
          '卸载 ' + item.meta.name + ' v' + item.meta.version + '？',
          '将保留其他版本、模型和会话。',
          '卸载'
        ))
      )
        return
      idle()
      await rm(packagePath(db.modelDir, item), { force: true })
      db.remove('apps', item.hash)
      break
    }
    case 'launch': {
      const item = installed()
      if (!item.current || !item.enabled) throw Error('请先启用')
      if (item.meta.companion) pets?.show(item)
      else windowFor(item)
      break
    }
    case 'publish':
    case 'export':
    case 'validate': {
      const source = project.parse(p)
      const bytes = pack(source),
        pkg = unpack(bytes)
      compile(pkg.code)
      if (op === 'validate') return pkg.meta
      const name = pkg.meta.id + '-' + pkg.meta.version + '.napp'
      if (op === 'export') return save(w, name, bytes)
      const file = join(workshop(), name)
      if (existsSync(file)) {
        if ((await readPackage(file)).hash !== pkg.hash) throw Error('请提升版本号后再次发布')
      } else await writeFile(file, bytes, { flag: 'wx' })
      return install(w, pkg)
    }
    case 'catalog': {
      const list: {
        name: string
        meta?: typeof example
        hash?: string
        workshopId?: string
        error?: string
        example?: boolean
        local?: boolean
      }[] = [
        {
          name: example.id,
          meta: example,
          hash: h3Hash,
          workshopId: modId,
          example: true,
          local: localExample(db)
        }
      ]
      for (const name of (await readdir(workshop())).filter((n) => n.endsWith('.napp')).slice(0, 500)) {
        try {
          const { meta, hash } = await readPackage(join(workshop(), name))
          if (meta.id !== example.id) list.push({ name, meta, hash, workshopId: appNumber(meta) })
        } catch {
          list.push({ name, error: '文件不完整或格式错误' })
        }
      }
      return list
    }
    case 'localInstall': {
      const file = key()
      if (basename(file) !== file || !file.endsWith('.napp') || file.includes(':'))
        throw Error('应用包文件名无效')
      return install(w, await readPackage(join(workshop(), file)), join(workshop(), file))
    }
    case 'bundle':
      return bundle(w, installed())
    case 'exportApp':
    case 'edit': {
      const a = installed(),
        source = { manifest: JSON.stringify(a.meta, null, 2), code: a.code }
      if (op === 'edit') {
        const prev = db.get('drafts', 'editor')
        if (
          prev &&
          (prev.code !== source.code || prev.manifest !== source.manifest) &&
          !(await confirm(w, '用此版本替换编辑器草稿？', '当前草稿未导出时，建议先取消并导出。', '替换草稿'))
        )
          return
        return source
      }
      return save(w, a.meta.id + '-' + a.meta.version + '.napp', pack(source))
    }
    case 'loadDraft':
      return db.get('drafts', 'editor')
    case 'saveDraft':
      db.set('drafts', 'editor', project.parse(p))
      break
    case 'sdk':
      return readFile(
        app.isPackaged ? join(engineDir(), 'studio.d.ts') : resolve('packages/sdk/index.d.ts'),
        'utf8'
      )
    case 'photo':
    case 'savePhoto': {
      const file = key()
      if (!/^[a-f0-9-]+\.png$/.test(file)) throw Error('无效文件')
      const bytes = await readFile(join(db.root, 'outputs', file))
      return op === 'photo'
        ? 'data:image/png;base64,' + bytes.toString('base64')
        : save(w, 'output.png', bytes)
    }
    case 'removeSession':
    case 'exportSession': {
      const id = key()
      const entries = db.list('entries').filter((e) => e.session === id)
      if (op === 'exportSession')
        return save(
          w,
          'session.json',
          JSON.stringify(entries.reverse(), (key, value) => (key === 'videoFolder' ? undefined : value), 2)
        )
      const detail = entries.some(
        (e) => (e.video && e.videoFolder) || e.blueprint?.clips?.some((c) => c.video && c.videoFolder)
      )
        ? '将删除会话记录和默认目录中的图片、视频。自选输出文件夹中的视频会保留。'
        : '会话中的图片、视频和本地记录将一并删除。'
      if (!(await confirm(w, '删除本次会话？', detail, '删除'))) return
      if (db.list('entries').some((e) => e.session === id && taskActive(e.status)))
        throw Error('请先结束该会话的任务')
      db.transaction(() => {
        for (const e of entries) db.remove('entries', e.id)
        db.remove('sessions', id)
      })
      for (const e of entries)
        for (const f of new Set([
          e.source,
          e.image,
          e.videoFolder ? undefined : e.video,
          ...(e.blueprint?.clips ?? [])
            .filter((c) => !c.videoFolder && c.video === 'h3-' + c.id + '.' + c.h3.settings.format)
            .map((c) => c.video)
        ]))
          if (f) await rm(join(db.root, 'outputs', f), { force: true })
      break
    }
    case 'playsetPackageSizes': {
      // Only inspect installed .napp files, never walk the model or project directories.
      const root = db.modelDir
      const sizes: Record<string, number | null> = {}
      for (const app of db.list('apps')) {
        if (!app.current || !app.workshopId) continue
        const file = await lstat(packagePath(root, app)).catch(() => undefined)
        sizes[app.workshopId] = file?.isFile() ? file.size : null
      }
      return sizes
    }
    case 'saveSet': {
      const value = playset.parse(p)
      if (value.id === defaultSet.id && value.name !== defaultSet.name) throw Error('默认播放集不能重命名')
      const loaded = db.loadedSet
      db.transaction(() => {
        db.set('playsets', value.id, value)
        if (loaded.id === value.id && loaded.name !== value.name) db.loadSet({ ...loaded, name: value.name })
      })
      return value
    }
    case 'deleteSet': {
      const id = key()
      if (id === defaultSet.id) throw Error('默认播放集不能删除')
      if (!db.get('playsets', id)) throw Error('播放集不存在')
      const active = db.loadedSet.id === id
      const detail = (active ? '将切回默认播放集并使用直接推理。' : '') + '所有作品和会话都会保留。'
      if (!(await confirm(w, '删除此播放集？', detail, '删除'))) return false
      db.transaction(() => {
        if (active) db.loadSet(defaultSet)
        db.remove('playsets', id)
      })
      return true
    }
    case 'exportSet': {
      const set = db.get('playsets', key())
      if (!set) throw Error('未找到播放集')
      // Export every saved row, including disabled and unresolved items, without app or model data.
      return save(w, 'playset-' + set.id + '.nplay', JSON.stringify(playset.parse(set), null, 2))
    }
    case 'importSet': {
      const file = await select(w, '导入播放集', ['nplay'])
      if (!file) return
      if ((await stat(file)).size > 65536) throw Error('播放集过大')
      const set = playset.parse(JSON.parse(await readFile(file, 'utf8')))
      set.id = randomUUID()
      db.set('playsets', set.id, set)
      return set
    }
    case 'loadSet':
    case 'launchSet': {
      const set = db.get('playsets', key())
      if (!set) throw Error('播放集不存在')
      await activatePlayset(set)
      db.loadSet(set)
      pets?.sync(true)
      return playsetTarget(set)
    }
    case 'modelDir': {
      idle()
      const dir = await select(w, '选择统一工坊根目录的上级文件夹', [])
      if (!dir) return
      const target = join(dir, 'NCNN-Workshop')
      if (
        !(await confirm(
          w,
          '迁移模型与插件到统一工坊？',
          target + '\n\n将复制全部已安装内容并校验。成功后只使用新目录，原目录保留为备份。',
          '迁移'
        ))
      )
        return
      idle()
      engines.close()
      await relocate(db, target)
      return true
    }
    case 'folder': {
      const folder = z.enum(['workshop', 'models', 'outputs', '']).parse(p)
      const error = await shell.openPath(
        folder === 'models'
          ? join(db.modelDir, 'content')
          : folder === 'workshop'
            ? workshop()
            : join(db.root, folder)
      )
      if (error) throw Error(error)
      break
    }
    default:
      throw Error('未知操作')
  }
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (rootWindow?.isDestroyed()) rootWindow = windowFor()
    rootWindow?.restore()
    rootWindow?.focus()
  })
  app.on('window-all-closed', () => app.quit())
  let draining = false
  app.on('before-quit', (event) => {
    if (draining) {
      event.preventDefault()
      return
    }
    pets?.close()
    agent?.stop()
    stopMeters()
    tasks?.shutdown()
    // Give the runner time to release mapped weight pages and remove its job directory.
    pulling?.abort()
    const cleanup = [closeH3(), sdkDownloads?.close(), hub?.close(), projectWork].filter(Boolean)
    if (cleanup.length) {
      event.preventDefault()
      draining = true
      void Promise.allSettled(cleanup).then(() => {
        draining = false
        app.quit()
      })
      return
    }
    db?.close()
  })
  void app
    .whenReady()
    .then(async () => {
      const root = app.isPackaged
        ? await prepareLibrary(dirname(process.execPath), app.getPath('userData'))
        : await prepareLibrary(app.getAppPath())
      try {
        db = new Store(root, app.getVersion())
      } catch (error) {
        throw Error('无法打开本地数据，请确认安装目录可写。\n' + root + '\n' + String(error))
      }
      nativeTheme.themeSource = db.settings.theme
      nativeTheme.on('updated', syncCaptions)
      await initializeContent(db)
      hub = new ModelHub(db)
      const previous = db.get('apps', oldH3Hash)
      if (previous?.current && localExample(db)) {
        try {
          const pkg = await inspectProject(h3Folder(db))
          if (pkg.hash === h3Hash) {
            const updated = {
              ...pkg,
              workshopId: modId,
              date: previous.date,
              enabled: previous.enabled,
              current: true
            }
            await persistPackage(db.modelDir, updated)
            db.select(updated, previous.enabled)
          }
        } catch {
          /* Keep old history if the independent project is incomplete. */
        }
      }
      setupProjects(db)
      setupVideo(db)
      sdkDownloads = new SdkDownloads(db, requestSdk)
      engines = new Engines(root, (line) => send('studio:log', line))
      pets = new Companions(db, () => {
        rootWindow?.restore()
        rootWindow?.show()
        rootWindow?.focus()
      })
      tasks = new Tasks(db, engines, notify, (item, text) => pets?.say(item, text))
      session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))
      session.defaultSession.setPermissionCheckHandler(() => false)
      if (!dev)
        session.defaultSession.webRequest.onBeforeRequest((details, cb) =>
          cb({
            cancel: !['file:', 'data:', 'blob:', 'devtools:', 'studio-video:', 'studio-project:'].includes(
              new URL(details.url).protocol
            )
          })
        )
      const cpu = await engines.check({
        id: 'cpu',
        name: '内置 CPU',
        root: '',
        version: app.getVersion(),
        devices: []
      })
      db.set('envs', 'cpu', cpu)
      await restorePlayset()
      agent = new AgentService(
        db,
        tasks,
        () => rootWindow,
        () => changingLibrary || draining
      )
      await agent.start()
      ipcMain.handle('studio', async (e, op, payload) => {
        const w = BrowserWindow.fromWebContents(e.sender)
        if (
          !w ||
          !allowed.has(e.sender.id) ||
          e.senderFrame !== e.sender.mainFrame ||
          e.senderFrame.url.split('#')[0] !== origin
        )
          throw Error('拒绝访问')
        if (draining) throw Error('正在关闭 Studio')
        const exclusive = libraryOps.has(op)
        if (
          hub.busy &&
          [
            'modelDir',
            'modelTransfer',
            'remove',
            'removeModel',
            'importModel',
            'import',
            'localInstall',
            'loadProject'
          ].includes(op)
        )
          throw Error('请先暂停模型传输')
        if (changingLibrary && (exclusive || op === 'run' || op === 'runBlueprint'))
          throw Error('正在处理本地资源，请稍后再试')
        if (exclusive) changingLibrary = true
        try {
          return await command(w, op, payload)
        } catch (error) {
          throw Error(error instanceof Error ? error.message.slice(0, 2600) : '操作失败')
        } finally {
          if (exclusive) changingLibrary = false
          if (
            exclusive &&
            !['loadSet', 'launchSet', 'saveSet'].includes(op) &&
            rootWindow &&
            !rootWindow.isDestroyed()
          )
            pets?.sync(false)
          if (exclusive || op === 'saveBlueprint' || op === 'deleteBlueprint') agent?.refresh()
          if (
            ![
              'agent',
              'modelSummary',
              'modelOpen',
              'projectView',
              'stopExample',
              'state',
              'sdkState',
              'sdkRefresh',
              'sdkDownload',
              'sdkCancel',
              'sdkShow',
              'h3Library',
              'h3Meters',
              'h3Live',
              'h3Pick',
              'h3Reveal',
              'h3Save',
              'windowMenu',
              'photo',
              'catalog',
              'playsetPackageSizes',
              'exportSet',
              'loadDraft',
              'sdk',
              'edit',
              'blueprintAsset',
              'blueprintFolder',
              'blueprints',
              'saveBlueprint',
              'deleteBlueprint',
              'saveDraft'
            ].includes(op)
          )
            notify()
        }
      })
      rootWindow = windowFor()
      pets.sync(true)
    })
    .catch((err) => {
      dialog.showErrorBox('NCNN Studio 启动失败', String(err))
      app.quit()
    })
}
