// Main-process adapter only. The offline build does not load or initialize Steam.
// All SDK references are erased by TypeScript. The caller supplies a live client.
import type { Client } from 'steamworks.js'
import { z } from 'zod'
import { workshopNumber } from '../protocol'
import { inspectContent } from './content'

export type SteamClient = {
  utils: Pick<Client['utils'], 'getAppId'>
  localplayer: Pick<Client['localplayer'], 'getSteamId'>
  workshop: Pick<
    Client['workshop'],
    | 'getAllItems'
    | 'getItem'
    | 'subscribe'
    | 'unsubscribe'
    | 'getSubscribedItems'
    | 'state'
    | 'download'
    | 'downloadInfo'
    | 'installInfo'
    | 'createItem'
    | 'updateItemWithCallback'
  >
}
type Detail = NonNullable<Awaited<ReturnType<SteamClient['workshop']['getItem']>>>
export interface Publication {
  id: string
  needsToAcceptAgreement: boolean
  url: string
}
export type UploadProgress = { stage: number; current: string; total: string }
export type Item = { id: string; title: string; description: string; updated: number; tags: string[] }
export type Subscription = {
  id: string
  ready: boolean
  needsUpdate: boolean
  downloading: boolean
  pending: boolean
  current?: string
  total?: string
}
const submission = z
  .object({
    title: z.string().trim().min(1).max(100),
    description: z.string().max(6000),
    changeNote: z.string().max(1000).optional(),
    visibility: z.enum(['private', 'friends', 'public', 'unlisted']).default('private')
  })
  .strict()
export type Submission = z.input<typeof submission>
export interface WorkshopProvider {
  browse(page: number, query?: string): Promise<{ items: Item[]; total: number }>
  subscriptions(): Subscription[]
  subscribe(id: string): Promise<void>
  unsubscribe(id: string): Promise<void>
  download(id: string): boolean
  resolveInstalled(id: string): ReturnType<typeof inspectContent>
  create(): Promise<Publication>
  submit(
    id: string,
    staging: string,
    details: Submission,
    progress?: (event: UploadProgress) => void
  ): Promise<Publication>
}
const fileId = (id: string) => BigInt(workshopNumber.parse(id))
function publication(id: bigint, needsToAcceptAgreement: boolean): Publication {
  const number = workshopNumber.parse(String(id))
  return {
    id: number,
    needsToAcceptAgreement,
    url: 'https://steamcommunity.com/sharedfiles/filedetails/?id=' + number
  }
}
export const workshopTerms = 'https://steamcommunity.com/sharedfiles/workshoplegalagreement'
const visibility = { public: 0, friends: 1, private: 2, unlisted: 3 } as const
const flags = {
  subscribed: 1,
  legacy: 2,
  installed: 4,
  needsUpdate: 8,
  downloading: 16,
  pending: 32
} as const

export class SteamWorkshop implements WorkshopProvider {
  private readonly ugc: SteamClient['workshop']
  constructor(
    private readonly client: SteamClient,
    private readonly appId: number
  ) {
    z.number().int().positive().max(4294967295).parse(appId)
    if (client.utils.getAppId() !== appId) throw Error('Steam AppID 不匹配')
    this.ugc = client.workshop
  }
  private eligible(item: Detail | null | undefined): item is Detail {
    return !!item && !item.banned && item.consumerAppId === this.appId
  }
  private async requireItem(id: string) {
    const key = fileId(id)
    const result = await this.ugc.getItem(key, { cachedResponseMaxAge: 0 })
    if (!this.eligible(result) || result.publishedFileId !== key) throw Error('工坊项目不可用或属于其他产品')
    return result
  }
  async browse(page = 1, query = '') {
    const q = z.string().trim().max(240).parse(query)
    const result = await this.ugc.getAllItems(
      z.number().int().min(1).max(10000).parse(page),
      q ? 11 : 1,
      0,
      this.appId,
      this.appId,
      q ? { searchText: q } : {}
    )
    const items = result.items
      .filter((item): item is Detail => this.eligible(item))
      .map((item) => ({
        id: workshopNumber.parse(String(item.publishedFileId)),
        title: item.title,
        description: item.description,
        updated: item.timeUpdated,
        tags: item.tags
      }))
    return { items, total: result.totalResults }
  }
  async subscribe(id: string) {
    const item = await this.requireItem(id)
    await this.ugc.subscribe(item.publishedFileId)
  }
  async unsubscribe(id: string) {
    const key = fileId(id)
    this.subscribed(key)
    await this.ugc.unsubscribe(key)
  }
  private subscribed(key: bigint) {
    if (!this.ugc.getSubscribedItems().includes(key)) throw Error('当前产品未订阅此作品')
  }
  private status(key: bigint): Subscription {
    const bits = this.ugc.state(key)
    const ready =
      (bits & flags.installed) !== 0 &&
      (bits & flags.subscribed) !== 0 &&
      !(bits & (flags.legacy | flags.needsUpdate | flags.downloading | flags.pending))
    const info = ready ? null : this.ugc.downloadInfo(key)
    return {
      id: workshopNumber.parse(String(key)),
      ready,
      needsUpdate: !!(bits & flags.needsUpdate),
      downloading: !!(bits & flags.downloading),
      pending: !!(bits & flags.pending),
      current: info?.current.toString(),
      total: info?.total.toString()
    }
  }
  subscriptions() {
    return this.ugc.getSubscribedItems().map((key) => this.status(key))
  }
  download(id: string) {
    const key = fileId(id)
    this.subscribed(key)
    if (this.status(key).ready) return false
    // True signals acceptance only. Wait for Steam's download completion before resolving.
    return this.ugc.download(key, false)
  }
  async resolveInstalled(id: string) {
    const key = fileId(id)
    this.subscribed(key)
    if (!this.status(key).ready) throw Error('Steam 下载或更新尚未完成')
    const info = this.ugc.installInfo(key)
    if (!info) throw Error('Steam 尚未提供安装目录')
    const content = await inspectContent(info.folder, id)
    const current = this.ugc.installInfo(key)
    if (!this.status(key).ready || current?.folder !== info.folder || current.timestamp !== info.timestamp)
      throw Error('校验期间作品发生变化，请刷新')
    return content
  }
  // Keep creation separate so the caller can persist the allocated ID before uploading.
  async create() {
    const created = await this.ugc.createItem(this.appId)
    return publication(created.itemId, created.needsToAcceptAgreement)
  }
  async submit(id: string, staging: string, details: Submission, progress?: (event: UploadProgress) => void) {
    const meta = submission.parse(details)
    const item = await this.requireItem(id)
    if (item.owner.steamId64 !== this.client.localplayer.getSteamId().steamId64)
      throw Error('只有作者可更新作品')
    const content = await inspectContent(staging, id)
    const update = {
      ...meta,
      visibility: visibility[meta.visibility],
      contentPath: staging,
      tags: [content.kind === 'mod' ? 'Mod' : 'Model']
    }
    return new Promise<Publication>((ok, fail) => {
      this.ugc.updateItemWithCallback(
        item.publishedFileId,
        update,
        this.appId,
        (result) => {
          if (result.itemId !== item.publishedFileId) return fail(Error('Steam 返回的作品 ID 不匹配'))
          ok(publication(result.itemId, result.needsToAcceptAgreement))
        },
        fail,
        (event) =>
          progress?.({
            stage: event.status,
            current: event.progress.toString(),
            total: event.total.toString()
          }),
        500
      )
    })
  }
}
