import { useState, type MouseEvent } from 'react'
import { ChevronLeft, ChevronRight, PanelLeft } from 'lucide-react'
import logo from '../../../assets/ncnn.svg'
import { useUI, update, perform, go, newSession, importModel, travel, popup } from './ui'

export function WindowBar({ toggleTheme }: { toggleTheme: () => void }) {
  const { fold, past, future } = useUI()
  const [active, setActive] = useState('')
  function foldSidebar() {
    update({ fold: !fold })
  }
  async function open(e: MouseEvent<HTMLButtonElement>, name: string) {
    const { left, bottom } = e.currentTarget.getBoundingClientRect()
    setActive(name)
    const action = await perform<string>('windowMenu', {
      name,
      x: Math.round(left),
      y: Math.round(bottom),
      folded: fold
    })
    setActive('')
    switch (action) {
      case 'new':
        return newSession()
      case 'model':
        return importModel()
      case 'import':
        return perform('import')
      case 'folder':
        return perform('folder', '')
      case 'sidebar':
        return foldSidebar()
      case 'theme':
        return toggleTheme()
      case 'studio':
        return go('工作台')
      case 'sets':
        return go('播放集')
      case 'queue':
        return go('任务中心')
      case 'settings':
        return go('设置')
      case 'developer':
        return go('开发者中心')
    }
  }
  return (
    <div className="windowBar">
      {popup ? (
        <div className="miniBrand">
          <img src={logo} alt="" />
          NCNN Studio
        </div>
      ) : (
        <>
          <button
            className="toggleSidebar"
            title="切换侧栏 (Ctrl+B)"
            aria-expanded={!fold}
            onClick={foldSidebar}
          >
            <PanelLeft />
          </button>
          <button title="后退 (Alt+←)" disabled={!past.length} onClick={() => travel('past')}>
            <ChevronLeft />
          </button>
          <button title="前进 (Alt+→)" disabled={!future.length} onClick={() => travel('future')}>
            <ChevronRight />
          </button>
          {['文件', '编辑', '视图', '帮助'].map((name) => (
            <button
              key={name}
              className="menuLabel"
              aria-haspopup="menu"
              aria-expanded={active === name}
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => void open(e, name)}
            >
              {name}
            </button>
          ))}
        </>
      )}
    </div>
  )
}
