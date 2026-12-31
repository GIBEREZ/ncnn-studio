import { session, type Session } from 'electron'
import { sdkEndpoint } from '../../protocol/sdks'

// Isolated, memory-only Chromium session. Keep the renderer's network ban.
let isolated: Session | undefined
export function requestSdk(url: string, signal: AbortSignal) {
  if (!sdkEndpoint(url)) throw Error('无效的下载地址')
  if (!isolated) {
    isolated = session.fromPartition('ncnn-official-sdk', { cache: false })
    isolated.webRequest.onBeforeRequest((details, reply) => {
      reply({ cancel: !sdkEndpoint(details.url) })
    })
  }
  return isolated.fetch(url, {
    signal,
    redirect: 'follow',
    credentials: 'omit',
    cache: 'no-store',
    headers: {
      'User-Agent': 'NCNN-Studio',
      Accept: url.startsWith('https://api.github.com/') ? 'application/vnd.github+json' : '*/*'
    }
  })
}
