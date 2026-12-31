import { zipSync, unzipSync, strFromU8, strToU8 } from 'fflate'
import { createHash } from 'node:crypto'
import { manifest, type Project } from '../../protocol'

const hash = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
export function pack(project: Project) {
  const meta = manifest.parse(JSON.parse(project.manifest))
  const files = { 'manifest.json': strToU8(JSON.stringify(meta, null, 2)), 'main.ts': strToU8(project.code) }
  const sums = Object.entries(files)
    .map(([name, data]) => hash(data) + '  ' + name)
    .join('\n')
  return zipSync({ ...files, SHA256SUMS: strToU8(sums) }, { level: 0 })
}
export function unpack(bytes: Uint8Array) {
  if (bytes.length > 400000) throw Error('应用包超过上限，请独立分发权重')
  const expected = new Set(['manifest.json', 'main.ts', 'SHA256SUMS'])
  // Packages contain only three bounded text entries. Never extract entry paths.
  const files = unzipSync(bytes, {
    filter: (entry) => {
      if (
        !expected.delete(entry.name) ||
        entry.compression !== 0 ||
        entry.size !== entry.originalSize ||
        entry.size > (entry.name === 'main.ts' ? 262144 : 16384)
      )
        throw Error('应用包含未允许的文件或压缩格式')
      return true
    }
  })
  if (expected.size) throw Error('应用包不完整')
  const sums = ['manifest.json', 'main.ts'].map((k) => hash(files[k]) + '  ' + k).join('\n')
  if (strFromU8(files.SHA256SUMS) !== sums) throw Error('内容校验失败')
  const meta = manifest.parse(JSON.parse(strFromU8(files['manifest.json'])))
  const code = strFromU8(files['main.ts'])
  if (!code.trim()) throw Error('应用代码为空')
  return { meta, code, hash: hash(strToU8(sums)) }
}
export function parseGraph(source: string) {
  const lines = source
    .trim()
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/))
  if (lines[0]?.[0] !== '7767517' || Number(lines[1]?.[0]) !== lines.length - 2)
    throw Error('需要 NCNN 文本 param，层数或文件头不正确')
  const consumed = new Set<string>(),
    produced = new Set<string>(),
    inputs: string[] = []
  for (const row of lines.slice(2)) {
    const n = Number(row[2]),
      m = Number(row[3])
    if (!Number.isSafeInteger(n) || !Number.isSafeInteger(m) || n < 0 || m < 0 || row.length < 4 + n + m)
      throw Error('模型层定义错误')
    for (const t of row.slice(4, 4 + n)) consumed.add(t)
    for (const t of row.slice(4 + n, 4 + n + m)) {
      produced.add(t)
      if (row[0] === 'Input') inputs.push(t)
    }
  }
  const outputs = [...produced].filter((x) => !consumed.has(x))
  if (!inputs.length || !outputs.length) throw Error('未识别输入输出节点')
  return { inputs, outputs }
}
