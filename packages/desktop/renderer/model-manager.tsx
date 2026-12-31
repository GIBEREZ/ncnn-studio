import { useEffect, useState } from 'react'
import { Check, Download, FolderOpen, FolderInput, Pause, HardDrive } from 'lucide-react'
import { setNames, type TransferRequest, type ModelSummary } from '../../protocol/model-hub'
import { Modal, perform, size } from './ui'
import './model-manager.css'
const format = (n: number) => (n >= 1073741824 ? (n / 1073741824).toFixed(2) + ' GiB' : size(n))
const info = {
  text: '基础权重、文本编码器及音视频解码器',
  image: '包含基础权重、视觉编码器和图像关键帧',
  reference: '图像、视频和音频参考所需权重',
  full: '全部官方文件，含 π-H3 加速所需权重，不含外部 LoRA'
}
export function ModelManager({ id, name, close }: { id: string; name: string; close: () => void }) {
  const [state, setState] = useState<ModelSummary>()
  const [set, choose] = useState<TransferRequest['set']>('text')
  const [source, select] = useState<'modelscope' | 'huggingface'>('modelscope')
  const [tick, reload] = useState(0)
  const [busy, wait] = useState(false)
  const [error, fail] = useState(false)
  useEffect(() => {
    let active = true,
      timer = 0
    async function read() {
      const status = await perform<ModelSummary>('modelSummary', id)
      if (!active) return
      setState(status)
      fail(!status)
      if (status?.job?.busy) timer = window.setTimeout(read, 700)
    }
    void read()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [id, tick])
  const job = state?.job
  const selected = state?.sets.find((p) => p.key === set)
  const disabled = busy || job?.busy
  async function transfer(from: TransferRequest['source']) {
    wait(true)
    try {
      await perform('modelTransfer', { id, source: from, set })
      reload((n) => n + 1)
    } finally {
      wait(false)
    }
  }
  return (
    <Modal title={'模型管理 · ' + name} close={close}>
      {state ? (
        <>
          <div className="model-disk">
            <div className="line">
              <HardDrive />
              <b className="grow">本地权重</b>
              <small>可用 {format(state.free)}</small>
            </div>
            <code title={state.directory}>{state.directory}</code>
            <div className="line wrap">
              <small className="grow">
                {state.files} 个文件 · {format(state.bytes)}
              </small>
              <button className="btn compact" onClick={() => perform('modelOpen', id)}>
                <FolderOpen />
                打开目录
              </button>
              <button className="btn compact" disabled={disabled} onClick={() => transfer('local')}>
                <FolderInput />
                本地导入
              </button>
            </div>
          </div>
          {state.official && (
            <>
              <div className="line wrap">
                <b className="grow">上游权重</b>
                <div className="tabs">
                  {(['modelscope', 'huggingface'] as const).map((s) => (
                    <button
                      key={s}
                      disabled={disabled}
                      className={source === s ? 'on' : ''}
                      onClick={() => select(s)}
                    >
                      {s === 'modelscope' ? '魔搭' : 'Hugging Face'}
                    </button>
                  ))}
                </div>
              </div>
              <small>
                {source === 'modelscope'
                  ? 'ModelScope · nihuisyzl/h3-ncnn'
                  : 'Hugging Face · nihui-szyl/h3-ncnn'}
                　/　h3
              </small>
              <div className="model-sets">
                {state.sets.map((s) => (
                  <button
                    key={s.key}
                    className="model-option"
                    aria-pressed={set === s.key}
                    disabled={disabled}
                    onClick={() => choose(s.key)}
                  >
                    <span className="line">
                      <strong className="grow">{setNames[s.key]}</strong>
                      {!s.missing && <Check />}
                      {format(s.bytes)}
                    </span>
                    <small>{info[s.key]}</small>
                    <small>
                      {s.present} / {s.count} 个文件 · {s.missing ? '缺少 ' + format(s.missing) : '已齐全'}
                    </small>
                  </button>
                ))}
              </div>
              {selected?.conflict && (
                <small className="danger">文件大小不符，已保留原文件。请先移出 {selected.conflict}</small>
              )}
              <small>只补齐缺少的文件。下载权重需遵守 MiniMax H3 Community License。</small>
            </>
          )}
          {job && (
            <div className="model-progress" role="status">
              <div className="line">
                <b className="grow">{job.phase}</b>
                {job.total > 0 && (
                  <small>
                    {format(job.done)} / {format(job.total)}
                  </small>
                )}
              </div>
              {job.busy && <progress max={job.total || 1} value={job.done} />}
              {job.file && <code>{job.file}</code>}
              {job.error && <small className="danger">{job.error}</small>}
            </div>
          )}
          <div className="line wrap">
            <button className="btn" onClick={() => reload((n) => n + 1)}>
              刷新
            </button>
            <span className="grow" />
            {job?.busy ? (
              <button className="btn" onClick={() => perform('modelPause')}>
                <Pause />
                暂停传输
              </button>
            ) : (
              selected && (
                <button
                  className="primary"
                  disabled={busy || !selected.missing || !!selected.conflict}
                  onClick={() => transfer(source)}
                >
                  {selected.missing ? <Download /> : <Check />}
                  {!selected.missing ? '已齐全' : job?.phase === '已暂停' ? '继续下载' : '下载缺失文件'}
                </button>
              )
            )}
          </div>
        </>
      ) : error ? (
        <button className="btn" onClick={() => reload((n) => n + 1)}>
          重新读取模型目录
        </button>
      ) : (
        <small>正在读取本地模型…</small>
      )}
    </Modal>
  )
}
