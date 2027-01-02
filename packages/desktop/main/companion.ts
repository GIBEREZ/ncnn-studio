import { BrowserWindow, Menu, screen, ipcMain } from 'electron'
import { join } from 'node:path'
import { z } from 'zod'
import { companion } from '../../protocol'
import type { Installed, Store } from './store'

function setPinned(win: BrowserWindow, pinned: boolean) {
  if (win.isDestroyed()) return
  if (pinned) win.setAlwaysOnTop(true, process.platform === 'win32' ? 'pop-up-menu' : 'floating')
  else win.setAlwaysOnTop(false)
}

// A companion has its own inert document and a dedicated preload. No Studio
// renderer bridge, app session, external assets or user-provided script.
export class Companions {
  private windows = new Map<string, { window: BrowserWindow; hash: string; playset: boolean }>()
  constructor(
    private db: Store,
    private focus: () => void
  ) {
    ipcMain.on('companion:control', (event, action) => {
      const win = BrowserWindow.fromWebContents(event.sender)
      if (
        !win ||
        event.senderFrame !== event.sender.mainFrame ||
        ![...this.windows.values()].some((v) => v.window === win)
      )
        return
      if (action === 'close') win.close()
      if (action === 'menu') {
        Menu.buildFromTemplate([
          { label: '返回 NCNN Studio', click: () => this.focus() },
          {
            label: '保持置顶',
            type: 'checkbox',
            checked: win.isAlwaysOnTop(),
            click: (item) => setPinned(win, item.checked)
          },
          { type: 'separator' },
          { label: '关闭桌宠', click: () => win.close() }
        ]).popup({ window: win })
      }
      if (Array.isArray(action)) {
        const delta = z
          .tuple([z.number().int().min(-4096).max(4096), z.number().int().min(-4096).max(4096)])
          .safeParse(action)
        if (!delta.success) return
        const { x, y, width, height } = win.getBounds()
        const { workArea: r } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
        win.setPosition(
          Math.min(r.x + r.width - width, Math.max(r.x, x + delta.data[0])),
          Math.min(r.y + r.height - height, Math.max(r.y, y + delta.data[1]))
        )
      }
    })
  }
  show(item: Installed, playset = false) {
    const { meta, hash } = item
    const existing = this.windows.get(meta.id)
    if (existing && existing.hash === hash) {
      existing.playset ||= playset
      if (!existing.window.isVisible()) existing.window.showInactive()
      return
    }
    const poses = companion.parse(meta.companion)
    existing?.window.destroy()
    if (this.windows.size >= 8) throw Error('最多同时打开 8 个桌宠')
    const { workArea: r } = screen.getPrimaryDisplay()
    const w = new BrowserWindow({
      title: meta.name,
      width: 172,
      height: 182,
      x: r.x + r.width - 210 - (this.windows.size % 4) * 180,
      y: r.y + r.height - 210 - Math.floor(this.windows.size / 4) * 190,
      transparent: true,
      frame: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      show: false,
      skipTaskbar: true,
      hasShadow: false,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: join(__dirname, '../preload/companion.js'),
        sandbox: true,
        contextIsolation: true,
        webSecurity: true,
        nodeIntegration: false,
        devTools: false
      }
    })
    this.windows.set(meta.id, { window: w, hash, playset })
    w.on('closed', () => {
      if (this.windows.get(meta.id)?.window === w) this.windows.delete(meta.id)
    })
    w.setMenu(null)
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    w.webContents.on('will-navigate', (e) => e.preventDefault())
    const html =
      '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><body style="margin:0">'
    void w
      .loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
      .then(() => {
        if (!w.isDestroyed()) {
          w.webContents.send('companion:init', poses)
          w.showInactive()
          // On Windows, showing a hidden frameless window can reset its Z order.
          setPinned(w, true)
        }
      })
      .catch(() => {
        if (!w.isDestroyed()) w.destroy()
      })
  }
  sync(load: boolean) {
    const current = this.db.list('apps').filter((a) => a.current && a.enabled && a.meta.companion)
    const active = this.db.loadedSet.items
      .filter((r) => r.enabled)
      .map((r) => current.find((a) => a.workshopId === r.id))
      .filter((a) => !!a)
    for (const pet of this.windows.values())
      if (!(pet.playset ? active : current).some((a) => a.hash === pet.hash)) pet.window.destroy()
    if (load)
      for (const item of active.slice(0, 8))
        if (this.windows.size < 8 || this.windows.has(item.meta.id)) this.show(item, true)
  }
  say(item: Installed, text: string) {
    const pet = this.windows.get(item.meta.id)
    if (pet?.hash === item.hash) pet.window.webContents.send('companion:say', text.slice(0, 48))
  }
  close() {
    for (const pet of this.windows.values()) pet.window.destroy()
  }
}
