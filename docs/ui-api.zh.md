# UI 接入 API

普通 Mod 用 `manifest.json` 配置界面。用户点「运行」后，Studio 把输入传给 `main.ts`，再显示返回值。完整示例见 [Mod 开发指南](guide.zh.md)。

## Mod 许可证

在 `manifest.json` 顶层填写 `license`。在「创意工坊」和「我的应用」中，卡片会把许可证名称显示在作者和版本号右侧。这个字段适用于全部三种布局，无需在 `main.ts` 中调用接口。

| 字段 | 类型 | 必填 | 默认值 | 长度上限 |
| --- | --- | --- | --- | --- |
| `license` | `string` | 否 | `""` | 100 个 UTF-16 代码单元 |

以下是 MiniMax H3 Vulkan 的部分清单字段，可对照[完整清单](../packages/mods/mod_17757120441093120676/manifest.json)。

```json
{
  "author": "nihui",
  "version": "1.0.1",
  "license": "Apache-2.0"
}
```

- 建议填写 SPDX 标识符，如 `MIT`、`Apache-2.0` 或 `BSD-3-Clause`。也可以填写自定义许可证名称。
- 显示时会去掉首尾空白。省略字段、留空或只填空白时显示「未声明许可」。非字符串和超长值无法通过[清单校验](../packages/protocol/index.ts)。
- 卡片展示的是作者声明的 Mod 许可证。Studio 不校验许可证内容，也不会据此判断模型权重、素材或 Studio 主程序的使用权限。发布时请一并提供适用的许可条款。

## 选择布局

| `mode` | 界面 | 参数位置 |
| --- | --- | --- |
| `chat` | 会话 | 输入框下方的「参数设置」 |
| `window` | 独立小窗 | 从「我的应用」打开后，点「参数设置」 |
| `workspace` | 工作区 | 侧栏常驻显示 |

`placeholder` 设置输入框提示。`fields` 最多放 20 个控件。每个控件都要有唯一的 `key`、显示名称 `label` 和类型 `type`。

## 添加控件

把[问候工具](guide.zh.md)的 `fields` 换成下面的数组。用 `value` 设置初始值。

```json
[
  { "key": "prefix", "label": "前缀", "type": "text", "value": "提示" },
  { "key": "count", "label": "次数", "type": "number", "min": 1, "max": 5, "value": 1 },
  { "key": "strength", "label": "强度", "type": "slider", "min": 0, "max": 1, "step": 0.1, "value": 0.5 },
  { "key": "greeting", "label": "问候语", "type": "select", "options": ["你好", "早上好"] },
  { "key": "show", "label": "显示前缀", "type": "checkbox", "value": true }
]
```

`text` 和 `select` 返回字符串，`number` 和 `slider` 返回数字，`checkbox` 返回布尔值。`select` 必须提供 `options`，默认选中第一项。

在 `main.ts` 里按 `key` 取值。下面只用到前缀、问候语和复选框。勾选「显示前缀」后，输入「小林」会得到「提示：你好，小林！」。

```ts
export default function run(ctx: StudioInput): StudioResult {
  const { show, prefix, greeting } = ctx.fields
  const title = show ? `${prefix}：` : ''
  return { text: `${title}${greeting}，${ctx.prompt.trim() || '世界'}！` }
}
```

## 读取输入

| 属性 | 内容 |
| --- | --- |
| `ctx.prompt` | 输入框里的文字 |
| `ctx.fields` | 控件当前值，例如 `ctx.fields.strength` |
| `ctx.history` | 当前会话最近 12 条已完成记录，含 `prompt` 和 `text` |
| `ctx.model` | 当前模型 ID |
| `ctx.image` | 图片或视频当前帧的宽高。需声明 `image` 权限 |
| `ctx.audio` | 16 kHz 单声道音频的采样率、样本数和句柄。需声明 `audio` 权限 |

未添加附件时，对应属性为 `undefined`。推理时用 `{ image: true }` 传入图片，或用 `{ handle: ctx.audio.handle }` 传入音频。

## 显示结果

| 返回值 | 界面效果 |
| --- | --- |
| `{ text: '完成' }` | 显示文字 |
| `{ image: out.handle }` | 显示灰度图或 RGB 图。张量形状为 `[宽, 高, 1]` 或 `[宽, 高, 3]` |
| `{ boxes: [{ x, y, w, h, label }] }` | 在图片上画框。左上角为原点，坐标和宽高用像素表示 |

可以同时返回文字和图片。图片默认乘以 255，像素值已经在 0–255 时加上 `scale: 1`。在普通会话里，只返回 `tensor` 或 `outputs` 会报错。

## 接入蓝图

启用 Mod 后，蓝图默认把 `prompt` 和控件转成输入端口，输出端口为 `text`。有 `image` 权限时会增加图片输入，有 `inference` 权限时会增加 `tensor` 和 `image` 输出。

要自定义端口，打开「开发者中心 → 蓝图接口」。自定义输入会替换默认输入，输出同理。端口支持 `text`、`number`、`boolean`、`tensor`、`image`。

例如，在「输出端口」里保留 `text`，再添加一个标识为 `length` 的数字端口。下面的代码从 `ctx.inputs` 读取输入，同时输出文本和长度。

```ts
export default function run(ctx: StudioInput): StudioResult {
  const text = String(ctx.inputs?.prompt ?? ctx.prompt).trim() || '世界'
  return { text, outputs: { length: text.length } }
}
```

## 修改 Studio 桌面界面

以下接口只供 Studio 渲染进程使用。普通 Mod 无法访问 `window.studio`，也不能在 `.napp` 中加载自定义 React 页面。

| 调用 | 用途 |
| --- | --- |
| `await window.studio.state()` | 获取应用、模型、会话和任务等状态 |
| `await window.studio.perform('run', request)` | 提交任务，返回任务 ID |
| `await window.studio.perform('cancel', id)` | 取消任务 |
| `window.studio.changed(fn)` | 状态变化时调用 `fn`，可再次调用 `state()` 读取结果 |
| `window.studio.log(fn)` | 接收日志文本 |

两个监听方法都返回取消监听函数，组件卸载时调用即可。

下面的代码在新会话里运行已启用的问候工具。用返回的 `id` 在 `(await window.studio.state()).entries` 中查找任务。

```ts
const id = await window.studio.perform('run', {
  session: crypto.randomUUID(),
  app: 'local.hello',
  prompt: '小林',
  fields: { greeting: '早上好' },
  input: '', output: '', shape: ''
})
```

请求字段见 [Request](../packages/protocol/index.ts)，可用操作见[预加载脚本](../packages/desktop/preload/index.ts)。

[H3 工作区](../packages/mods/mod_17757120441093120676/workspace.tsx)是官方特例。Studio 会[校验项目文件](../packages/desktop/main/projects.ts)，再由[界面加载器](../packages/desktop/renderer/project-ui.tsx)传入 `fields`、`params` 和 `playset`。仅把 `mode` 设为 `workspace` 不会加载自定义页面。
