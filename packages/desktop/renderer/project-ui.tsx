import * as React from 'react'
import * as jsx from 'react/jsx-runtime'
import { api, go } from './ui'
import { VideoWorkspace } from './video-kit'
import { h3VideoPeer } from '../../protocol/h3'
export { Preview } from './video-kit'
import type { Request } from '../../protocol'

type Props = { fields: Request['fields']; params?: React.ReactNode; playset?: string }
type Views = { css: string; H3Workspace: React.ComponentType<Props> }
// The main process serves only the byte-pinned, reviewed view. Community
// programs continue to run exclusively through the sandbox SDK.
function useViews() {
  const [view, set] = React.useState<Views | null>()
  React.useEffect(() => {
    let alive = true
    const url = 'studio-project://view/workspace.mjs'
    void api
      .perform('projectView')
      .then(async (custom) => {
        if (!alive) return
        if (!custom) {
          set({
            css: '',
            H3Workspace: (props) => (
              <VideoWorkspace {...props} title="MiniMax H3 Vulkan" adapterLabel="π-H3" />
            )
          })
          return
        }
        const m = await import(/* @vite-ignore */ url)
        if (!alive) return
        const ui = m.default({
          react: React,
          'react/jsx-runtime': jsx,
          [h3VideoPeer]: { VideoWorkspace }
        })
        set(ui)
      })
      .catch(() => {
        if (alive) set(null)
      })
    return () => {
      alive = false
    }
  }, [])
  return view
}
export function H3Workspace(props: Props) {
  const ui = useViews()
  if (!ui)
    return (
      <div className="content">
        <p>{ui === null ? '项目界面缺失或校验失败，请重新载入完整项目。' : '正在载入项目…'}</p>
        {ui === null && (
          <button className="btn" onClick={() => go('创意工坊')}>
            创意工坊
          </button>
        )}
      </div>
    )
  return (
    <>
      <style>{ui.css}</style>
      <ui.H3Workspace {...props} />
    </>
  )
}
