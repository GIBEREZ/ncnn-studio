import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterPack as mergeLicenses } from './notices.mjs'

export function afterPack(context) {
  mergeLicenses(context)

  // Ship both guides in one offline manual. Only source links need the repository.
  const { homepage } = JSON.parse(readFileSync('package.json', 'utf8'))
  const guide = readFileSync('docs/guide.zh.md', 'utf8').replaceAll('](ui-api.zh.md#', '](#')
  const api = readFileSync('docs/ui-api.zh.md', 'utf8')
    .replaceAll('](guide.zh.md)', '](#mod-开发指南)')
    .replaceAll('](../packages/', '](' + homepage + '/blob/main/packages/')
  writeFileSync(join(context.appOutDir, 'resources/engine/README.md'), guide.trimEnd() + '\n\n' + api)
}
