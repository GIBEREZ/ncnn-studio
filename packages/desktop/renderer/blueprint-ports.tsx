import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { Manifest } from '../../protocol'
import { blueprintPorts, component, kinds } from '../../protocol/blueprint'
import { Modal, problem, toast } from './ui'

type Ports = NonNullable<Manifest['blueprint']>
type Port = NonNullable<Ports['inputs']>[number]
const types = ['text', 'number', 'boolean', 'tensor', 'image'] as const
export function PortEditor({
  meta,
  save,
  close
}: {
  meta: Manifest
  save: (v: Ports | undefined) => void
  close: () => void
}) {
  const [ports, set] = useState<Ports>(meta.blueprint ?? {})
  const defaults = component({ ...meta, blueprint: undefined })
  const [side, tab] = useState<'inputs' | 'outputs'>('inputs')
  const left = side === 'inputs'
  const custom = !!ports[side]
  const rows =
    ports[side] ??
    defaults[side].map(({ key, label, type, required }) => ({
      key,
      label,
      type: type === 'any' || type === 'audio' || type === 'video' ? 'text' : type,
      required
    }))
  function update(next?: Port[]) {
    set({ ...ports, [side]: next })
  }
  function patch(i: number, value: Partial<Port>) {
    update(rows.map((p, j) => (i === j ? { ...p, ...value } : p)))
  }
  function apply() {
    const result = blueprintPorts.safeParse(ports)
    if (!result.success) {
      const issue = result.error.issues[0]
      return toast(
        (issue.path[0] === 'inputs' ? '输入' : '输出') +
          ' · ' +
          (issue.path.includes('key')
            ? '标识需以小写字母开头，限英文、数字、点、下划线和短横线'
            : issue.path.includes('label')
              ? '请填写端口名称'
              : issue.message),
        true
      )
    }
    if (result.data.inputs?.some((p) => p.type === 'image') && !meta.permissions.includes('image'))
      return toast('图像输入需要先在清单中声明 image 权限', true)
    try {
      save(result.data.inputs || result.data.outputs ? result.data : undefined)
    } catch (e) {
      problem(e)
    }
  }
  return (
    <Modal title="蓝图接口" close={close} wide>
      <div className="line wrap">
        <div className="tabs">
          {(['inputs', 'outputs'] as const).map((s) => (
            <button key={s} className={side === s ? 'on' : ''} onClick={() => tab(s)}>
              {s === 'inputs' ? '输入端口' : '输出端口'}
            </button>
          ))}
        </div>
        <span className="grow" />
        {custom ? (
          <button className="btn compact" onClick={() => update()}>
            恢复自动接口
          </button>
        ) : (
          <small>自动接口 · 编辑后切换为自定义</small>
        )}
      </div>
      <p>
        {left
          ? '在 main.ts 中用 ctx.inputs 读取连线和手动输入。prompt 同时传给 ctx.prompt。'
          : '在 main.ts 中返回 outputs 对象，键名对应端口标识。图像和张量使用推理返回的 handle。'}
      </p>
      <div className="form">
        {rows.map((p, i) => (
          <div className="bpPortRow" key={i}>
            <input
              aria-label={'端口名称 ' + (i + 1)}
              placeholder="名称"
              maxLength={48}
              value={p.label}
              onChange={(e) => patch(i, { label: e.target.value })}
            />
            <input
              aria-label={'端口标识 ' + (i + 1)}
              placeholder="英文标识"
              maxLength={90}
              value={p.key}
              onChange={(e) => patch(i, { key: e.target.value })}
            />
            <select
              aria-label={'端口类型 ' + (i + 1)}
              value={p.type}
              onChange={(e) => patch(i, { type: e.target.value as Port['type'] })}
            >
              {types.map((t) => (
                <option key={t} value={t}>
                  {kinds[t]}
                </option>
              ))}
            </select>
            <label>
              <input
                type="checkbox"
                checked={!!p.required}
                onChange={(e) => patch(i, { required: e.target.checked })}
              />
              {left ? '必填' : '必返'}
            </label>
            <button title="移除端口" className="icon" onClick={() => update(rows.filter((_, j) => i !== j))}>
              <Trash2 />
            </button>
          </div>
        ))}
        <button
          className="btn"
          disabled={rows.length >= 24}
          onClick={() => update([...rows, { key: '', label: '', type: 'text' }])}
        >
          <Plus />
          添加端口
        </button>
      </div>
      <small>修改会写入 manifest.json，原有业务代码保持不变。发布新版本后，在任务中心添加该组件。</small>
      <div className="actions">
        <span className="grow" />
        <button className="btn" onClick={close}>
          取消
        </button>
        <button className="primary" onClick={apply}>
          写入清单
        </button>
      </div>
    </Modal>
  )
}
