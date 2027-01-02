import { ipcRenderer } from 'electron'
import type { Companion } from '../../protocol'
ipcRenderer.once('companion:init', (_, pet: Companion) => {
  const css = document.createElement('style')
  css.textContent = `
  body{display:flex;align-items:center;justify-content:end;flex-direction:column;height:100vh;user-select:none;overflow:hidden;font:13px/1.35 'Microsoft YaHei',sans-serif}
  output{margin-bottom:6px;max-width:148px;max-height:38px;overflow:hidden;overflow-wrap:anywhere;color:#212121;background:#fff;border:1px solid #bbb;padding:5px 9px;border-radius:14px;box-shadow:0 2px 6px #0002;text-align:center}
  canvas{image-rendering:pixelated;cursor:grab;width:120px;height:120px;filter:drop-shadow(0 1px 0 white) drop-shadow(1px 0 white) drop-shadow(-1px 0 white) drop-shadow(0 -1px white)}
  canvas:active{cursor:grabbing}
  div{width:104px;height:9px;border-radius:50%;background:#0003;margin-top:-6px;margin-bottom:5px;z-index:-1}
  @media (prefers-reduced-motion:no-preference){canvas{animation:breathe 3s ease-in-out infinite}canvas.play{animation:jump .45s ease-out}@keyframes breathe{50%{transform:translateY(-2px)}}@keyframes jump{45%{transform:translateY(-9px) rotate(-5deg)}}}
 `
  document.head.append(css)
  const bubble = document.createElement('output'),
    canvas = document.createElement('canvas')
  canvas.width = 24
  canvas.height = 24
  canvas.setAttribute('aria-label', '桌宠，单击互动，拖动移动，右键菜单')
  canvas.tabIndex = 0
  canvas.title = '单击互动 · 拖动移动 · 右键菜单'
  document.body.append(bubble, canvas, document.createElement('div'))
  const ctx = canvas.getContext('2d')!
  const colors = ['#212121', '#424242', '#616161', '#757575', '#9e9e9e', '#bdbdbd', '#e0e0e0', '#f5f5f5']
  function draw(rows: string[]) {
    ctx.clearRect(0, 0, 24, 24)
    rows.forEach((row, y) =>
      [...row].forEach((pixel, x) => {
        if (pixel !== '.') {
          ctx.fillStyle = colors[Number(pixel)]
          ctx.fillRect(x, y, 1, 1)
        }
      })
    )
  }
  let timer = 0
  let index = 0
  function say(text: string) {
    clearTimeout(timer)
    bubble.textContent = text
    bubble.hidden = false
    draw(pet.happy)
    canvas.className = 'play'
    timer = window.setTimeout(() => {
      bubble.hidden = true
      canvas.className = ''
      draw(pet.idle)
    }, 3000)
  }
  function greet() {
    say(pet.greetings[index++ % pet.greetings.length])
  }
  draw(pet.idle)
  bubble.hidden = true
  setInterval(() => {
    if (!bubble.hidden) return
    draw(pet.blink)
    setTimeout(() => {
      if (bubble.hidden) draw(pet.idle)
    }, 155)
  }, 4100)
  let point: { x: number; y: number } | undefined,
    moved = false
  canvas.onpointerdown = (e) => {
    if (e.button !== 0) return
    canvas.setPointerCapture(e.pointerId)
    point = { x: e.screenX, y: e.screenY }
    moved = false
  }
  canvas.onpointermove = (e) => {
    if (!point) return
    const dx = Math.round(e.screenX - point.x),
      dy = Math.round(e.screenY - point.y)
    if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return
    moved = true
    point = { x: e.screenX, y: e.screenY }
    ipcRenderer.send('companion:control', [dx, dy])
  }
  canvas.onpointerup = () => {
    if (point && !moved) greet()
    point = undefined
  }
  canvas.onpointercancel = () => {
    point = undefined
  }
  window.oncontextmenu = (e) => {
    e.preventDefault()
    ipcRenderer.send('companion:control', 'menu')
  }
  window.onkeydown = (e) => {
    if (e.key === 'Escape') ipcRenderer.send('companion:control', 'close')
    if (e.key === 'Enter' || e.key === ' ') greet()
  }
  ipcRenderer.on('companion:say', (_, text: string) => say(text))
})
