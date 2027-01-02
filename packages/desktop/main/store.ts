import type { Graph } from '../../protocol/blueprint'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'
import type {
  Settings,
  Extension,
  State,
  Model,
  Session,
  Environment,
  Entry,
  Project,
  Playset
} from '../../protocol'
import { taskActive } from '../../protocol'
import { defaultSet } from '../../protocol/playsets'
export type Installed = Extension & { code: string }
interface Tables {
  agent: { endpoint: string; enabled: boolean; publications: Record<string, string> }
  blueprints: Graph
  sdkReleases: import('../../protocol/sdks').Release
  sdkFiles: import('../../protocol/sdks').Downloaded
  h3Assets: import('../../protocol/h3').Asset
  h3Prefs: import('../../protocol/h3').H3Settings
  playsets: Playset
  playback: Playset
  apps: Installed
  models: Model
  sessions: Session
  entries: Entry
  envs: Environment
  settings: Settings
  storage: string
  drafts: Project
  folders: string
}
const defaults: Settings = { theme: 'system', env: 'cpu', device: 0, model: '', precision: 0, idle: 120 }
export class Store {
  private db: DatabaseSync
  constructor(
    public root: string,
    private version: string
  ) {
    for (const name of ['adapters', 'temp', 'outputs']) mkdirSync(join(root, name), { recursive: true })
    this.db = new DatabaseSync(join(root, 'studio.sqlite'))
    this.db.exec(
      'PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS items (kind TEXT, id TEXT, value TEXT NOT NULL, PRIMARY KEY(kind,id))'
    )
    // Model locations move with the executable unless an external workshop was selected.
    this.transaction(() => {
      if (!this.get('playsets', defaultSet.id)) this.set('playsets', defaultSet.id, defaultSet)
      for (const model of this.list('models')) {
        if (!model.workshopId) continue
        const directory = join(this.modelDir, 'content', 'model_' + model.workshopId)
        if (model.directory !== directory) this.set('models', model.id, { ...model, directory })
      }
    })
    for (const e of this.list('entries'))
      if (taskActive(e.status))
        this.set('entries', e.id, { ...e, status: '已中断', text: '上次运行意外结束' })
  }
  list<K extends keyof Tables>(kind: K): Tables[K][] {
    return this.db
      .prepare('SELECT value FROM items WHERE kind=? ORDER BY rowid DESC')
      .all(kind)
      .map((v) => JSON.parse(String(v.value)))
  }
  get<K extends keyof Tables>(kind: K, id: string): Tables[K] | undefined {
    const row = this.db.prepare('SELECT value FROM items WHERE kind=? AND id=?').get(kind, id)
    return row ? JSON.parse(String(row.value)) : undefined
  }
  set<K extends keyof Tables>(kind: K, id: string, value: Tables[K]) {
    this.db.prepare('INSERT OR REPLACE INTO items VALUES (?,?,?)').run(kind, id, JSON.stringify(value))
  }
  remove(kind: keyof Tables, id: string) {
    this.db.prepare('DELETE FROM items WHERE kind=? AND id=?').run(kind, id)
  }
  transaction(fn: () => void) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      fn()
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  select(item: Installed, enabled = true, before?: () => void) {
    this.transaction(() => {
      before?.()
      for (const a of this.list('apps'))
        if (a.meta.id === item.meta.id && a.current)
          this.set('apps', a.hash, { ...a, current: false, enabled: false })
      this.set('apps', item.hash, { ...item, current: true, enabled })
    })
  }
  // Keep the applied order and switches separate from edits saved in the manager.
  playsetWarning?: string
  get loadedSet() {
    return this.get('playback', 'loaded') ?? defaultSet
  }
  loadSet(set: Playset, warning?: string) {
    this.set('playback', 'loaded', set)
    this.playsetWarning = warning
  }
  get h3OutputDir() {
    return this.get('folders', 'h3-output')
  }
  get modelDir() {
    return this.get('folders', 'workshop') || join(this.root, 'workshop')
  }
  modelPath(m: Model) {
    return m.workshopId
      ? join(this.modelDir, 'content', 'model_' + m.workshopId, 'model')
      : join(m.directory || join(this.root, 'models'), m.hash)
  }
  get settings() {
    return this.get('settings', 'local') ?? defaults
  }
  settingsUpdate(fields: Partial<Settings>) {
    this.set('settings', 'local', { ...this.settings, ...fields })
  }
  snapshot(): State {
    return {
      playsets: this.list('playsets'),
      loadedSet: this.loadedSet,
      playsetWarning: this.playsetWarning,
      apps: this.list('apps').map(({ code, ...rest }) => rest),
      models: this.list('models'),
      envs: this.list('envs'),
      sessions: this.list('sessions'),
      entries: this.list('entries').sort((a, b) => b.date - a.date),
      modelDir: this.modelDir,
      h3OutputDir: this.h3OutputDir,
      settings: this.settings,
      root: this.root,
      version: this.version
    }
  }
  close() {
    this.db.close()
  }
}
