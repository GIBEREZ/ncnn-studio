import { z } from 'zod'

const pattern =
  /^ncnn-(\d{8})-(windows-vs20\d\d|ubuntu-\d{4}|linux(?:-x86_64|-aarch64)?)(?:-vulkan)?(-shared)?\.zip$/
export const sdkName = z.string().regex(pattern)
const tag = z.string().regex(/^\d{8}$/)
export const sdkRelease = z
  .object({
    tag,
    assets: z
      .array(
        z
          .object({
            name: sdkName,
            sha256: z.string().regex(/^[0-9a-f]{64}$/),
            size: z.string().regex(/^\d{1,4}(?:\.\d{1,3})? [KMG]B$/)
          })
          .strict()
      )
      .min(1)
      .max(90)
  })
  .strict()
  .refine(
    (r) =>
      r.assets.every((a) => a.name.startsWith('ncnn-' + r.tag + '-')) &&
      new Set(r.assets.map((a) => a.name)).size === r.assets.length
  )
export type Release = z.infer<typeof sdkRelease>
export type SdkAsset = Release['assets'][number]
export type Downloaded = { name: string; sha256: string; bytes: number; modified: number }
export type SdkProgress = {
  name: string
  stage: 'refresh' | 'download' | 'verify' | 'extract' | 'build'
  bytes: number
  total: number
}
export type SdkState = {
  root: string
  releases: Release[]
  downloaded: string[]
  progress?: SdkProgress
  message?: string
  error?: string
}
export function describePackage(name: string) {
  const [, version, target, shared] = pattern.exec(sdkName.parse(name))!
  const windows = target.startsWith('windows-')
  const label = windows
    ? 'VS ' + target.slice(-4)
    : target.startsWith('ubuntu-')
      ? 'Ubuntu ' + target.slice(-4, -2) + '.' + target.slice(-2)
      : target.replace('linux', 'Linux').replace('-', ' ')
  return { version, target, windows, label, shared: !!shared }
}
export const latestPage = 'https://github.com/Tencent/ncnn/releases/latest'
export function packageUrl(name: string) {
  const { version } = describePackage(name)
  return 'https://github.com/Tencent/ncnn/releases/download/' + version + '/' + name
}
// The renderer supplies only a catalog filename. Restrict Chromium's redirect
// chain as well, including GitHub's short-lived signed asset links.
export function sdkEndpoint(input: string) {
  if (!URL.canParse(input)) return false
  const url = new URL(input)
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return false
  if (
    url.hostname === 'release-assets.githubusercontent.com' ||
    url.hostname === 'objects.githubusercontent.com'
  )
    return /^\/github-production-release-asset(?:-[a-z0-9]+)?\//.test(url.pathname)
  if (url.hostname === 'api.github.com') return url.pathname === '/repos/Tencent/ncnn/releases/latest'
  if (url.hostname !== 'github.com') return false
  if (/^\/Tencent\/ncnn\/releases\/(?:latest|(?:tag|expanded_assets)\/\d{8})$/.test(url.pathname)) return true
  const name = url.pathname.split('/').pop()
  return !!name && pattern.test(name) && url.origin + url.pathname === packageUrl(name)
}
export function parseReleaseApi(data: unknown) {
  const src = z
    .object({
      tag_name: tag,
      assets: z.array(
        z.object({
          name: z.string(),
          size: z.number(),
          digest: z.string().nullable().optional(),
          browser_download_url: z.string()
        })
      )
    })
    .parse(data)
  const assets = src.assets
    .filter((a) => pattern.test(a.name) && a.browser_download_url === packageUrl(a.name))
    .map((a) => ({
      name: a.name,
      sha256: a.digest?.replace(/^sha256:/, ''),
      size: (a.size / 1048576).toFixed(1) + ' MB'
    }))
  return sdkRelease.parse({ tag: src.tag_name, assets })
}
export function parseReleasePage(version: string, html: string) {
  const assets: SdkAsset[] = []
  for (const row of html.split(/<\/li>/i)) {
    const link = /href="(\/Tencent\/ncnn\/releases\/download\/\d{8}\/([^"]+))"/.exec(row)
    if (!link || !pattern.test(link[2]) || 'https://github.com' + link[1] !== packageUrl(link[2])) continue
    const sha256 = row.match(/sha256:([0-9a-f]{64})\b/)?.[1]
    const size = row.match(/>\s*(\d+(?:\.\d+)? [KMG]B)\s*</)?.[1]
    if (!sha256 || !size) throw Error('官方清单缺少文件大小或 SHA-256')
    assets.push({ name: link[2], sha256, size })
  }
  return sdkRelease.parse({ tag: version, assets })
}
