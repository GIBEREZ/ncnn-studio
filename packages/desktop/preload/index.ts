import { contextBridge, ipcRenderer } from 'electron'
import type { API } from '../../protocol'
function listen(channel: string, fn: (line: string) => void) {
  const handler = (_event: Electron.IpcRendererEvent, line: string) => fn(line)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}
const methods = [
  'agent',
  'state',
  'sdkState',
  'sdkRefresh',
  'sdkDownload',
  'sdkCancel',
  'sdkShow',
  'sdkAttach',
  'h3Library',
  'h3Pick',
  'h3Output',
  'h3Meters',
  'h3Live',
  'h3Save',
  'h3Reveal',
  'windowMenu',
  'run',
  'blueprints',
  'saveBlueprint',
  'deleteBlueprint',
  'blueprintAsset',
  'blueprintFolder',
  'runBlueprint',
  'cancel',
  'priority',
  'settings',
  'environment',
  'check',
  'rebuild',
  'removeEnv',
  'free',
  'installExample',
  'stopExample',
  'projectView',
  'modelSummary',
  'modelTransfer',
  'modelPause',
  'modelOpen',
  'loadProject',
  'projectFolder',
  'importModel',
  'removeModel',
  'import',
  'subscribe',
  'disable',
  'remove',
  'launch',
  'publish',
  'export',
  'validate',
  'catalog',
  'localInstall',
  'exportApp',
  'edit',
  'loadDraft',
  'saveDraft',
  'sdk',
  'photo',
  'savePhoto',
  'removeSession',
  'exportSession',
  'folder'
]
methods.push(
  'bundle',
  'attach',
  'modelDir',
  'playsetPackageSizes',
  'saveSet',
  'deleteSet',
  'exportSet',
  'importSet',
  'loadSet',
  'launchSet'
)
const api: API = {
  state: () => ipcRenderer.invoke('studio', 'state'),
  perform: (op, p) =>
    methods.includes(op) ? ipcRenderer.invoke('studio', op, p) : Promise.reject(Error('操作未授权')),
  changed: (f) => listen('studio:change', f),
  log: (f) => listen('studio:log', f)
}
contextBridge.exposeInMainWorld('studio', api)
