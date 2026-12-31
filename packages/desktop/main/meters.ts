import { cpus, totalmem, freemem } from 'node:os'
import { existsSync } from 'node:fs'
import { statfs } from 'node:fs/promises'
import { join, parse } from 'node:path'
import { spawn, type ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'
import type { Meters } from '../../protocol/h3'

// Use one hidden sampler per host, shared by open windows. No guest-supplied commands.
const counters = String.raw`
$ErrorActionPreference='SilentlyContinue'
while ($true) {
  $d=Get-CimInstance Win32_PerfFormattedData_PerfDisk_LogicalDisk | Where-Object Name -eq $env:STUDIO_VOLUME
  $g=$null
  if ($env:STUDIO_GPU_COUNTERS -eq '1') {
    $g=Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine |
      Group-Object { $_.Name -replace '^pid_\d+_', '' } |
      ForEach-Object { ($_.Group | Measure-Object UtilizationPercentage -Sum).Sum } |
      Measure-Object -Maximum | Select-Object -ExpandProperty Maximum
  }
  [Console]::WriteLine(('{0},{1},{2}' -f $d.DiskReadBytesPersec,$d.DiskWriteBytesPersec,$g))
  Start-Sleep -Milliseconds 1100
}`
const workers = new Set<ChildProcess>()
let idle: NodeJS.Timeout | undefined
let disk: Partial<Meters> = {},
  gpu: Partial<Meters> = {}
let sampled = 0,
  gpuTime = 0
function cpuTime() {
  let idle = 0,
    total = 0
  for (const { times: t } of cpus()) {
    idle += t.idle
    total += t.user + t.nice + t.sys + t.irq + t.idle
  }
  return { idle, total }
}
let prev = cpuTime(),
  cpu: number | undefined
const bounded = (x: number) => Math.min(100, Math.max(0, x))
function monitor(file: string, args: string[], onLine: (line: string) => void, env: NodeJS.ProcessEnv) {
  const child = spawn(file, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], env })
  workers.add(child)
  child.on('error', () => {})
  child.once('close', () => workers.delete(child))
  createInterface({ input: child.stdout }).on('line', (line) => {
    if (workers.has(child)) onLine(line)
  })
}
function start(drive: string) {
  const dir = join(process.env.SystemRoot || 'C:\\Windows', 'System32')
  const smi = join(dir, 'nvidia-smi.exe')
  const nvidia = existsSync(smi)
  if (nvidia)
    monitor(
      smi,
      [
        '--query-gpu=name,utilization.gpu,memory.used,memory.total',
        '--format=csv,noheader,nounits',
        '-l',
        '1'
      ],
      (line) => {
        const [name, pct, used, total] = line.split(',').map((v) => v.trim())
        if (!pct || !Number.isFinite(+pct)) return
        const now = Date.now()
        if (now - gpuTime < 500 && Number(gpu.gpu) > +pct) return
        gpuTime = now
        gpu = {
          gpuName: name,
          gpu: bounded(+pct),
          gpuMemory: Number(used) * 1048576,
          gpuTotal: Number(total) * 1048576
        }
      },
      process.env
    )
  monitor(
    join(dir, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', counters],
    (line) => {
      const [r, w, g] = line.trim().split(',')
      sampled = Date.now()
      disk = { read: r ? Number(r) : undefined, write: w ? Number(w) : undefined }
      if (g && Number.isFinite(+g)) {
        gpuTime = sampled
        gpu = { gpu: bounded(+g), gpuName: 'Windows · 最忙 GPU 引擎' }
      }
    },
    { ...process.env, STUDIO_VOLUME: drive, STUDIO_GPU_COUNTERS: nvidia ? '0' : '1' }
  )
}
export function stopMeters() {
  clearTimeout(idle)
  idle = undefined
  for (const child of workers) child.kill()
  workers.clear()
  disk = {}
  gpu = {}
}
export async function readMeters(root: string): Promise<Meters> {
  const drive = parse(root).root.replace(/[\\/]$/, '')
  if (!idle) start(drive)
  clearTimeout(idle)
  idle = setTimeout(stopMeters, 5500)
  const t = cpuTime()
  if (t.total - prev.total >= 250) {
    cpu = bounded(100 * (1 - (t.idle - prev.idle) / (t.total - prev.total)))
    prev = t
  }
  const stat = await statfs(root)
  const total = totalmem()
  return {
    cpu,
    total,
    memory: total - freemem(),
    drive,
    disk: stat.bavail * stat.bsize,
    capacity: stat.blocks * stat.bsize,
    ...(Date.now() - gpuTime < 4500 ? gpu : {}),
    ...(Date.now() - sampled < 6000 ? disk : {})
  }
}
