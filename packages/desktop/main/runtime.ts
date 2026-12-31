import { app } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { join, resolve, dirname } from 'node:path'
import { digest } from '../../protocol/digest'
export { digest }
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, writeFile, copyFile, rm, rename, mkdtemp } from 'node:fs/promises'
import type { Device, Environment } from '../../protocol'

export const engineDir = () =>
  app.isPackaged ? join(process.resourcesPath, 'engine') : resolve('.local/bundle')
const adapterSrc = () => (app.isPackaged ? join(engineDir(), 'adapter') : resolve('packages/native/adapter'))
export type Input = { name: string; shape: number[]; values: Float32Array }
export type Output = { name: string; shape: number[]; offset: number; length: number }
export type Options = { backend: number; device: number; precision: number; param?: string; bin?: string }
export type BuildLog = (line: string) => void

function cmake(args: string[], log: BuildLog) {
  return new Promise<void>((ok, fail) => {
    const child = spawn('cmake', args, { windowsHide: true, timeout: 300000 })
    let last = ''
    const print = (data: Buffer) => {
      last = (last + data).slice(-2400)
      log(data.toString())
    }
    child.stdout.on('data', print)
    child.stderr.on('data', print)
    child.once('error', fail)
    child.once('exit', (code) =>
      code === 0 ? ok() : fail(Error('CMake 构建失败，请检查 MSVC、CUDA 和 cuDNN。\n' + last))
    )
  })
}
class Worker {
  private child: ChildProcessWithoutNullStreams
  private wait?: { id: string; resolve: (value: unknown) => void; reject: (error: Error) => void }
  private stderr = ''
  dead = false
  timer?: NodeJS.Timeout
  constructor(dll: string, root: string) {
    const paths = [
      dirname(dll),
      join(root, 'bin'),
      ...['CUDA_PATH', 'CUDNN_ROOT', 'CUDNN_PATH'].flatMap((k) =>
        process.env[k] ? [join(process.env[k]!, 'bin'), join(process.env[k]!, 'bin/x64')] : []
      )
    ]
    const env = { ...process.env, Path: [...paths, process.env.Path].join(';') }
    this.child = spawn(join(engineDir(), 'ncnn-runtime.exe'), [dll], {
      windowsHide: true,
      cwd: engineDir(),
      env
    })
    this.child.stderr.on('data', (b) => {
      this.stderr = (this.stderr + b).slice(-900)
    })
    this.child.stdin.on('error', (e) => this.stop(e.message))
    this.child.on('error', (e) => this.stop(e.message))
    this.child.once('exit', (code) => this.stop('Runtime 已退出 (' + code + ') ' + this.stderr))
    createInterface({ input: this.child.stdout }).on('line', (line) => {
      try {
        const res = JSON.parse(line)
        const current = this.wait
        if (!current || res.id !== current.id) throw Error('无效的 RPC 响应')
        if (res.error) current.reject(Error(res.error.message))
        else current.resolve(res.result)
      } catch (e) {
        this.stop(String(e))
      }
    })
  }
  async rpc<T>(method: string, params: object, signal?: AbortSignal): Promise<T> {
    if (this.wait || this.dead || signal?.aborted) throw Error('推理进程不可用或已取消')
    clearTimeout(this.timer)
    const id = randomUUID()
    const abort = () => this.stop('已取消')
    signal?.addEventListener('abort', abort, { once: true })
    const timeout = setTimeout(() => this.stop('Runtime 响应超时'), method === 'devices' ? 30000 : 300000)
    try {
      return (await new Promise<unknown>((resolve, reject) => {
        this.wait = { id, resolve, reject }
        this.child.stdin.write(
          JSON.stringify({ id, jsonrpc: '2.0', method, params: { ...params, protocol: 1 } }) + '\n'
        )
      })) as T
    } finally {
      clearTimeout(timeout)
      signal?.removeEventListener('abort', abort)
      this.wait = undefined
    }
  }
  stop(reason = '结束进程') {
    if (this.dead) return
    this.dead = true
    clearTimeout(this.timer)
    this.wait?.reject(Error(reason))
    // Each child owns one model. Do not unload CUDA DLLs in the Electron process.
    if (this.child.exitCode === null) this.child.kill()
  }
}
export class Engines {
  private pool = new Map<string, Worker>()
  private building = false
  constructor(
    private base: string,
    private log: BuildLog
  ) {}
  private dll(id: string) {
    return join(id === 'cpu' ? engineDir() : join(this.base, 'adapters', id), 'ncnn-adapter.dll')
  }
  close() {
    for (const w of this.pool.values()) w.stop()
    this.pool.clear()
  }
  async execute(
    env: Environment,
    model: Options,
    inputs: Input[],
    outputs: string[],
    signal: AbortSignal,
    idle: number
  ) {
    const key = [env.id, model.backend, model.device].join('/')
    let w = this.pool.get(key)
    if (!w || w.dead) {
      w = new Worker(this.dll(env.id), env.root)
      this.pool.set(key, w)
    }
    try {
      return await this.run(w, model, inputs, outputs, signal)
    } finally {
      if (idle > 0 && !w.dead) w.timer = setTimeout(() => w!.stop(), idle * 1000)
      else w.stop()
    }
  }
  private async run(w: Worker, model: Options, inputs: Input[], outputs: string[], signal?: AbortSignal) {
    const dir = await mkdtemp(join(this.base, 'temp', 'task-'))
    try {
      const input = join(dir, 'input.f32'),
        output = join(dir, 'output.f32')
      await writeFile(
        input,
        Buffer.concat(
          inputs.map((t) => Buffer.from(t.values.buffer, t.values.byteOffset, t.values.byteLength))
        )
      )
      const meta = await w.rpc<{ ms: number; cached: boolean; outputs: Output[] }>(
        'infer',
        { model, input, output, inputs: inputs.map(({ name, shape }) => ({ name, shape })), outputs },
        signal
      )
      const bytes = await readFile(output)
      return { ...meta, bytes }
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 3 })
    }
  }
  async check(env: Environment, dll = this.dll(env.id)) {
    const probe = new Worker(dll, env.root)
    try {
      env.devices = await probe.rpc<Device[]>('devices', {})
    } finally {
      probe.stop()
    }
    for (const device of env.devices) {
      this.log('自检 · ' + device.name + '\n')
      const w = new Worker(dll, env.root)
      try {
        const { bytes } = await this.run(
          w,
          { backend: device.backend, device: device.index, precision: 0 },
          [{ name: 'x', shape: [3], values: new Float32Array([-3, 0, 2]) }],
          ['y']
        )
        if (
          bytes.length !== 12 ||
          bytes.readFloatLE(0) !== 0 ||
          bytes.readFloatLE(4) !== 0 ||
          bytes.readFloatLE(8) !== 2
        )
          throw Error('自检结果异常')
      } catch (e) {
        device.check = String(e)
      } finally {
        w.stop()
      }
    }
    if (!env.devices.length || env.devices.every((d) => d.check))
      throw Error('环境自检未通过 ' + env.devices.map((d) => d.check).join(' '))
    return env
  }
  async attach(file: string) {
    const hash = (await digest([file])).slice(0, 32)
    const id = 'abi1-' + hash
    const target = this.dll(id)
    const env: Environment = {
      id,
      name: 'Adapter · ' + hash.slice(0, 6),
      root: dirname(file),
      version: 'ABI 1',
      devices: []
    }
    if (!existsSync(target)) {
      await mkdir(dirname(target), { recursive: true })
      const tmp = target + '.pending'
      await copyFile(file, tmp)
      if (!(await digest([tmp])).startsWith(hash)) throw Error('适配器复制期间发生变化')
      await this.check(env, tmp)
      await rename(tmp, target)
    } else await this.check(env)
    return env
  }
  async build(root: string, force = false) {
    if (this.building) throw Error('已有环境正在构建')
    this.building = true
    try {
      const config = join(root, 'lib/cmake/ncnn/ncnnConfig.cmake')
      const content = await readFile(config, 'utf8').catch(() => {
        throw Error('请选择包含 lib/cmake/ncnn/ncnnConfig.cmake 的 install 目录')
      })
      const version = content.match(/set\(NCNN_VERSION\s+"?([^")\s]+)/)?.[1] || 'custom'
      const files: string[] = []
      for (const path of [join(root, 'include'), join(root, 'lib'), adapterSrc()]) {
        for (const item of await readdir(path, { recursive: true, withFileTypes: true })) {
          if (item.isFile() && /\.(h|cpp|hpp|cmake|lib|txt|inl)$/i.test(item.name))
            files.push(join(item.parentPath, item.name))
        }
      }
      this.log('校验 SDK、工具链及适配器…\n')
      for (const path of [process.env.CUDA_PATH, process.env.CUDNN_ROOT, process.env.CUDNN_PATH]) {
        if (path)
          for (const relative of [
            'version.json',
            'include/cudnn_version.h',
            'include/cuda.h',
            'lib/x64/cudnn.lib'
          ]) {
            if (existsSync(join(path, relative))) files.push(join(path, relative))
          }
      }
      const seed = JSON.stringify([
        root,
        process.arch,
        process.env.CUDA_PATH,
        process.env.CUDNN_ROOT,
        process.env.Path,
        process.env.VCToolsVersion,
        process.env.CMAKE_GENERATOR,
        files.sort()
      ])
      const id = (await digest(files, seed)).slice(0, 32)
      const dll = this.dll(id)
      const env = { id, root, version, name: 'NCNN ' + version + ' · ' + id.slice(0, 6), devices: [] }
      if (existsSync(dll) && !force) {
        this.log('已命中适配器缓存\n')
        return await this.check(env)
      }
      const work = await mkdtemp(join(this.base, 'temp', 'build-'))
      try {
        const args = ['-S', adapterSrc(), '-B', work, '-A', 'x64', '-Dncnn_DIR=' + dirname(config)]
        const compile = ['--build', work, '--config', 'Release', '--target', 'ncnn-adapter']
        await cmake(args, this.log)
        try {
          await cmake(compile, this.log)
        } catch (error) {
          if (!/LNK2038.*RuntimeLibrary/i.test(String(error))) throw error
          this.log('检测到 MSVC 运行库差异，尝试静态 CRT。\n')
          await cmake([...args, '-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded'], this.log)
          await cmake(compile, this.log)
        }
        const built = join(work, 'Release/ncnn-adapter.dll')
        const result = await this.check(env, built)
        await mkdir(dirname(dll), { recursive: true })
        for (const [k, w] of this.pool) if (k.startsWith(id + '/')) w.stop()
        const tmp = dll + '.pending'
        await copyFile(built, tmp)
        await rename(tmp, dll)
        return result
      } finally {
        await rm(work, { recursive: true, force: true, maxRetries: 3 })
      }
    } finally {
      this.building = false
    }
  }
}
