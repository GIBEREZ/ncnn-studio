import { app, BrowserWindow, dialog, Menu, nativeTheme, type MenuItemConstructorOptions } from 'electron'
import { z } from 'zod'

// The Windows caption buttons sit over the same surface as the sidebar.
export function caption() {
  return nativeTheme.shouldUseDarkColors
    ? { height: 34, color: '#171717', symbolColor: '#f5f5f5' }
    : { height: 34, color: '#f5f5f5', symbolColor: '#424242' }
}
export function syncCaptions() {
  const colors = caption()
  for (const w of BrowserWindow.getAllWindows()) {
    if (w.isDestroyed()) continue
    w.setBackgroundColor(colors.color)
    w.setTitleBarOverlay(colors)
  }
}
const menuRequest = z
  .object({
    name: z.enum(['文件', '编辑', '视图', '帮助']),
    x: z.number().int().nonnegative(),
    y: z.number().int().nonnegative(),
    folded: z.boolean()
  })
  .strict()

export function openWindowMenu(win: BrowserWindow, request: unknown) {
  const { name, x, y, folded } = menuRequest.parse(request)
  const bounds = win.getContentBounds()
  if (x >= bounds.width || y > 80) throw Error('菜单位置无效')
  return new Promise<string>((resolve) => {
    const command = (label: string, id: string, accelerator?: string): MenuItemConstructorOptions => ({
      label,
      accelerator,
      click: () => resolve(id)
    })
    const separator: MenuItemConstructorOptions = { type: 'separator' }
    const templates: Record<typeof name, MenuItemConstructorOptions[]> = {
      文件: [
        command('新建会话', 'new', 'Ctrl+N'),
        separator,
        command('导入模型…', 'model'),
        command('导入应用包…', 'import'),
        command('打开数据目录', 'folder'),
        separator,
        { label: '关闭窗口', role: 'close' }
      ],
      编辑: [
        { label: '撤销', role: 'undo' },
        { label: '重做', role: 'redo' },
        separator,
        { label: '剪切', role: 'cut' },
        { label: '复制', role: 'copy' },
        { label: '粘贴', role: 'paste' },
        separator,
        { label: '全选', role: 'selectAll' }
      ],
      视图: [
        command(folded ? '展开侧栏' : '折叠侧栏', 'sidebar', 'Ctrl+B'),
        command('切换深浅主题', 'theme'),
        separator,
        command('工作台', 'studio'),
        command('播放集', 'sets'),
        command('任务中心', 'queue'),
        separator,
        command('设置', 'settings')
      ],
      帮助: [
        command('开发者中心', 'developer'),
        {
          label: '键盘快捷键',
          click: () => {
            void dialog.showMessageBox(win, {
              message: '键盘快捷键',
              detail: 'Ctrl + N　新建会话\nCtrl + B　切换侧栏\nCtrl + Enter　运行\nAlt + ← / →　后退或前进',
              buttons: ['关闭']
            })
          }
        },
        {
          label: '关于 NCNN Studio',
          click: () => {
            void dialog.showMessageBox(win, {
              message: 'NCNN Studio ' + app.getVersion(),
              detail: '本地推理工作台 · Windows x64\n© GIBEREZ',
              buttons: ['关闭']
            })
          }
        }
      ]
    }
    Menu.buildFromTemplate(templates[name]).popup({
      window: win,
      x,
      y,
      callback: () => setImmediate(() => resolve(''))
    })
  })
}
