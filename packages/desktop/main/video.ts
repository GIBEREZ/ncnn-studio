import { protocol } from 'electron'
import { Readable } from 'node:stream'
import { createReadStream } from 'node:fs'
import type { Store } from './store'
import { outputFile } from './h3'

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'studio-project',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true }
  },
  { scheme: 'studio-video', privileges: { standard: true, secure: true, stream: true } }
])
export function setupVideo(db: Store) {
  protocol.handle('studio-video', async (request) => {
    const match = /^studio-video:\/\/output\/([0-9a-f-]{36})(?:\/([0-9a-f-]{36}))?$/.exec(request.url)
    if (!match || !['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 404 })
    try {
      const { file, size } = await outputFile(db, match[1], match[2])
      const range = request.headers.get('range')
      const m = range && /^bytes=(\d*)-(\d*)$/.exec(range)
      const start = m ? (m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))) : 0
      const end = m && m[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1
      if ((range && !m) || start > end || start >= size)
        return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } })
      const headers = new Headers({
        'Content-Type': file.endsWith('.mkv') ? 'video/x-matroska' : 'video/webm',
        'Accept-Ranges': 'bytes',
        'Content-Length': String(end - start + 1),
        'Cache-Control': 'no-store'
      })
      if (m) headers.set('Content-Range', `bytes ${start}-${end}/${size}`)
      return new Response(
        request.method === 'HEAD'
          ? null
          : (Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream),
        { headers, status: m ? 206 : 200 }
      )
    } catch {
      return new Response(null, { status: 404 })
    }
  })
}
