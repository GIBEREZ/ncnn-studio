import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'

export async function digest(files: string[], seed = '') {
  const hash = createHash('sha256').update(seed)
  for (const file of files) {
    const h = createHash('sha256')
    for await (const chunk of createReadStream(file)) h.update(chunk)
    hash.update(h.digest())
  }
  return hash.digest('hex')
}
