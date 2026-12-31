import { VideoWorkspace, type VideoProps } from '../../desktop/renderer/video-kit'
import './workspace.css'

// Studio supplies controls, playback and resource meters via its video SDK.
const sizes = [[256,160],[512,288],[832,480],[1280,736],[768,768],[480,832],[736,1280]]
export function H3Workspace(props: Omit<VideoProps,'title'>) {
  return <div className="minimax-workspace"><VideoWorkspace {...props} title="MiniMax H3 Vulkan" sizes={sizes} adapterLabel="π-H3" /></div>
}
