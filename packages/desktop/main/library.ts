import { backup, DatabaseSync } from 'node:sqlite'
import { copyFile, lstat, mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { digest } from '../../protocol/digest'

async function info(path: string) {
  try {
    return await lstat(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

async function copyTree(from: string, to: string) {
  const source = await info(from)
  if (!source) return
  if (!source.isDirectory()) throw Error('无法迁移目录或链接 ' + from)
  await mkdir(to)
  for (const entry of await readdir(from, { withFileTypes: true })) {
    const src = join(from, entry.name),
      dst = join(to, entry.name)
    if (entry.isDirectory()) await copyTree(src, dst)
    else if (entry.isFile()) {
      await copyFile(src, dst, 1)
      if ((await digest([src])) !== (await digest([dst]))) throw Error('迁移校验失败 ' + src)
    } else throw Error('不能自动迁移链接 ' + src)
  }
}

// Use SQLite's online backup to include committed WAL pages. Never transfer a
// live database by copying the main file alone, or merge two installations.
async function migrate(legacy: string, target: string) {
  const parent = dirname(target)
  const staging = await mkdtemp(join(parent, '.library-migrate-'))
  try {
    const dbPath = join(staging, 'studio.sqlite')
    const db = new DatabaseSync(join(legacy, 'studio.sqlite'), { readOnly: true })
    try {
      await backup(db, dbPath)
    } finally {
      db.close()
    }
    const snapshot = new DatabaseSync(dbPath)
    try {
      if (snapshot.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok')
        throw Error('旧数据库未通过校验')
      snapshot.prepare('SELECT kind,id,value FROM items LIMIT 1').get()
    } finally {
      snapshot.close()
    }
    for (const name of ['outputs', 'adapters', 'models', 'workshop']) {
      await copyTree(join(legacy, name), join(staging, name))
    }
    // Commit only after verifying all data. Keep the legacy library as a backup.
    if (await info(target)) throw Error('目标目录已存在，请勿覆盖 ' + target)
    await rename(staging, target)
  } catch (error) {
    if (dirname(staging) === parent && basename(staging).startsWith('.library-migrate-'))
      await rm(staging, { recursive: true, force: true }).catch(() => {})
    throw error
  }
}

export async function prepareLibrary(installDir: string, oldUserData?: string) {
  const target = resolve(installDir, 'library')
  const legacy = oldUserData && resolve(oldUserData, 'library')
  try {
    const current = await info(target)
    if (current && !current.isDirectory()) throw Error('数据目录无效 ' + target)
    if (!current && legacy && (await info(join(legacy, 'studio.sqlite')))?.isFile()) {
      const rel = target.toLowerCase()
      if (rel.startsWith(legacy.toLowerCase() + '\\')) throw Error('不能在旧数据目录内安装')
      await migrate(legacy, target)
    }
    await mkdir(target, { recursive: true })
    return target
  } catch (error) {
    throw Error(
      '无法初始化 ' + target + '。请确认安装目录可写且空间充足。旧数据保留在原位置。\n' + String(error)
    )
  }
}
