#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { draft, manifest } from '../protocol'
import { modTool } from '../protocol/agent'
import { appNumber } from '../desktop/main/content'
import { pack, unpack } from '../desktop/main/workshop'
import ts from 'typescript'

const [, , command, arg = '.', dest] = process.argv
const dir = resolve(arg)
try {
  switch (command) {
    case 'init': {
      mkdirSync(dir, { recursive: true })
      const write = (path: string, source: string) => writeFileSync(join(dir, path), source, { flag: 'wx' })
      write('manifest.json', draft.manifest)
      write('main.ts', draft.code)
      write('studio.d.ts', readFileSync(resolve('packages/sdk/index.d.ts'), 'utf8'))
      write(
        'tsconfig.json',
        JSON.stringify(
          {
            compilerOptions: { strict: true, noEmit: true, target: 'ES2022', lib: ['ES2022'], types: [] },
            include: ['*.ts']
          },
          null,
          2
        )
      )
      console.log(dir)
      break
    }
    case 'describe': {
      const meta = manifest.parse(JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')))
      console.log(JSON.stringify(modTool(meta, appNumber(meta)).tool, null, 2))
      break
    }
    case 'pack':
    case 'check': {
      const project = {
        manifest: readFileSync(join(dir, 'manifest.json'), 'utf8'),
        code: readFileSync(join(dir, 'main.ts'), 'utf8')
      }
      const program = ts.createProgram([join(dir, 'main.ts'), resolve('packages/sdk/index.d.ts')], {
        noEmit: true,
        target: ts.ScriptTarget.ES2022,
        strict: true,
        types: [],
        lib: ['lib.es2022.d.ts']
      })
      const errors = ts.getPreEmitDiagnostics(program)
      if (errors.length)
        throw Error(
          ts.formatDiagnostics(errors, {
            getCurrentDirectory: () => dir,
            getCanonicalFileName: (n) => n,
            getNewLine: () => '\n'
          })
        )
      const bytes = pack(project),
        info = unpack(bytes)
      if (command === 'pack') {
        const path = dest || join(dir, info.meta.id + '-' + info.meta.version + '.napp')
        writeFileSync(path, bytes, { flag: 'wx' })
        console.log(path)
      }
      console.log(info.meta.id, info.hash)
      break
    }
    case 'inspect': {
      const { meta, hash } = unpack(readFileSync(dir))
      console.log({ meta, hash })
      break
    }
    default:
      console.log('pnpm studio init|check|describe|pack <目录> [输出.napp]\npnpm studio inspect <文件.napp>')
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e))
  process.exitCode = 1
}
