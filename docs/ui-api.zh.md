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

## 统一组件协议 v1

在 `manifest.json` 中声明 `fields` 和可选的 `blueprint` 即可。工作区、蓝图、CLI 和 MCP 读取[同一份组件定义](../packages/protocol/blueprint.ts)。Mod 继续使用 `sdkVersion: 1` 和原来的默认导出函数，无需引入 MCP 依赖、启动服务或为每个 Agent 写代码。

### 字段和端口

| 声明 | 对应输入 | 省略时的值 |
| --- | --- | --- |
| `text` | 字符串 | 空字符串 |
| `select` | 字符串枚举 | 第一项 |
| `number`、`slider` | 数字，受 `min` 和 `max` 限制 | `min` 或 0 |
| `checkbox` | 布尔值 | `false` |
| `image` 端口 | 蓝图连线或共享图片的 UUID | 无 |
| `tensor` 端口 | 蓝图连线或含 `shape`、`data` 的对象 | 无 |

- 字段 `value` 优先于上表的默认值。数字的 `step` 用作控件步长和工具提示。字段与端口可填写可选的 `description`，最长 300 个 UTF-16 代码单元。
- 未声明 `blueprint.inputs` 时生成 `prompt`、各字段和已获权的图片输入。明确声明端口时，按端口顺序合并同键同类型的控件，再追加未列出的字段。提示词请使用保留键 `prompt`。自定义标量端口会生成工作区控件。图片需要 `image` 权限，原始张量通过蓝图或 MCP 传入。
- 每个方向最多显式声明 24 个端口。同一方向内 `key` 唯一。MCP 要求显式传入标为 `required` 的端口，拒绝未知参数。张量限 1 至 4 维，元素总数与形状乘积必须相等，最多 16,384 个有限 FP32 值。Mod 通过 `ctx.inputs` 获得本次执行的句柄，外部不能指定内部句柄。
- 标量值可从 `ctx.fields` 读取。蓝图与 MCP 使用相同执行器，输入也会进入 `ctx.inputs`。普通工作区按显式蓝图声明提供标量 `ctx.inputs`。返回自定义端口时使用 `outputs`，键名和类型需要与声明相符。未声明输出端口时沿用 `text` 及推理权限对应的 `tensor`、`image`。

下面的片段可以加入已有清单。蓝图中的「增益」滑块会同时成为 MCP 的数值参数。

```json
{
  "fields": [
    { "key": "gain", "label": "增益", "type": "slider", "min": 0, "max": 2, "step": 0.25, "value": 1 }
  ],
  "blueprint": {
    "inputs": [
      { "key": "value", "label": "输入值", "type": "number", "required": true }
    ],
    "outputs": [
      { "key": "product", "label": "乘积", "type": "number", "required": true }
    ]
  }
}
```

在 `main.ts` 中只实现一次计算。

```ts
export default function run(ctx: StudioInput): StudioResult {
  const product = Number(ctx.fields.value) * Number(ctx.fields.gain)
  return { text: String(product), outputs: { product } }
}
```

使用 `pnpm studio describe <Mod目录>` 预览[生成的工具名称和输入定义](../packages/protocol/agent.ts)。传入 `{"value":4,"gain":0.75}` 后，查询完成的任务可在 `outputs` 中读到端口 `product` 的数值 3。

## Codex 与 MCP

1. 打开 Studio，在「我的应用」导入可信 Mod。进入「播放集」添加并启用它，点击「加载该播放集」。仅保存编辑不会改变当前服务。
2. 打开「Agent 集成」，点击「开启 MCP 服务」和「测试连接」。本地自检使用同一套 STDIO 启动参数，检查握手和工具发现。它不会启动模型或发送推理请求。
3. 点击「接入 Codex」并核对弹窗。自动方式使用 Windows 当前用户目录下的 `Programs/OpenAI/Codex/bin/codex.exe` 执行 `codex mcp add`。如果未检测到 CLI，展开「查看手动配置」，复制到 Codex 的 `config.toml`。请先备份自定义配置，遇到同名服务需先核对。详见 [Codex MCP 配置](https://developers.openai.com/codex/mcp/)。
4. 保持 Studio 运行，在 Codex 新会话里要求「查看 ncnn_studio 的可用工具，调用问候工具向小林说早上好，再查询结果」。第一次运行请在 Studio 确认。工具列表变更会发送 MCP 通知，若客户端缓存列表，可重新打开会话。
5. 移动安装目录前可点「移除配置」，移动后重新接入。关闭服务会断开所有客户端并清空临时授权。已提交的任务仍由 Studio 管理，可在任务中心停止。

### 工具清单

| 名称 | 参数及用途 |
| --- | --- |
| `studio_status` | 空对象，返回已加载播放集、工具名、依赖问题和确认状态 |
| `studio_assets` | 空对象，返回明确共享的素材 ID、类型和文件名 |
| `mod_<数字ID>` | 按组件定义校验输入，提交单个组件任务，返回 `taskId` |
| `flow_<去掉连字符的蓝图UUID>` | 运行用户显式发布的蓝图副本，返回 `taskId` |
| `studio_task` | 传入 `{"taskId":"任务UUID"}`，返回状态、进度、耗时和输出 |
| `studio_cancel` | 传入相同的任务 ID 请求取消，随后查询最终状态 |

组件和蓝图异步执行。请按需查询直到 `done` 为真，再检查 `status`。数字、开关和文本保留类型，张量返回形状与前 32 个元素的预览，图片和视频返回输出文件名。文件保存在 Studio 管理的输出位置。服务只允许查询或取消本次开启期间由该服务提交的最近 1,024 个任务。

### 发布蓝图

在「任务中心」保存蓝图，在「Agent 集成 → 蓝图工具」点击「发布为 MCP 工具」。只发布自己信任的蓝图，调用会使用该版已绑定的素材、模型和输出位置。未连入上游的文本输入节点会生成 `text_N` 参数，N 是该节点在蓝图节点数组中从 1 起算的位置。省略时沿用原值，调用传入的文本不会修改保存的蓝图。编辑后需要重新发布。停用某个所需 Mod 并重新加载播放集后，相关工具会撤下。

### 素材与 H3

在「共享素材」中选择图片、音频、视频或 LoRA。每次服务最多共享 64 个文件。Mod 图片端口接收图片 UUID。H3 的 `refs` 接收 `{id,kind}` 数组，`loras` 接收 `{id,scale,enabled}` 数组。不能直接传入磁盘路径或权重目录。取消共享会阻止后续直接调用继续使用该引用，已发布蓝图中的绑定需单独取消发布。

安装并加载 MiniMax H3 Vulkan 后，`mod_17757120441093120676` 会提供 `t2va`、`fl2va`、`ref2va` 三种模式。它使用本机 H3 权重和输出设置，生成参数默认值见工具定义。先传入 `{"prompt":"一只白猫","mode":"t2va","width":512,"height":480,"frames":22}` 预估内存。需要实际生成视频时显式传入 `"estimate": false`。种子是十进制字符串。

### 本地通信和权限

- Studio 默认关闭 MCP。开关、通道标识、发布的蓝图版本保存在本地库。STDIO 桥接程序经 Windows 命名管道连接运行中的 Studio，不监听 HTTP 端口。单条 JSON-RPC 输入最多 1 MiB。协议参阅 [MCP 工具](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)。
- 共用本地通道的客户端能读取工具说明、已共享素材名称和调用结果。配置仅交给可信客户端。云端 Agent 可能向服务商传输这些内容。Studio 不提供任意文件访问、安装 Mod、修改系统配置或执行命令的 MCP 工具。
- 默认逐次确认运行。勾选自动运行会授权本次服务的全部连接。切换播放集、工具集改变、关闭服务或退出会恢复逐次确认。自动运行可能占用显存、生成文件或读写已授权的 Mod 存储。
- CLI 可用 Node 运行安装目录的 `resources/engine/studio.cjs`。命令参数依次是手动配置 `args` 的第二项、`list` 或 `call`、工具名和一个 JSON 对象。开发环境使用 `packages/cli/studio.cjs`。留空操作名时进入 STDIO 模式。

## 独立桌宠窗口

普通 `mode: "window"` 会打开独立的 Studio 工作台小窗。再声明 `companion` 后，宿主创建透明、无边框、默认置顶的桌宠窗口。宿主管理位置、菜单和生命周期。Mod 不能调用 Electron、注入 HTML 或自行创建任意子窗口。

| 字段 | 内容 |
| --- | --- |
| `companion.idle`、`blink`、`happy` | 每帧 24 行，每行 24 个字符。点表示透明，0 至 7 为由深到浅的灰阶 |
| `companion.greetings` | 单击时循环显示的 1 至 12 句短语，每句最多 48 个 UTF-16 代码单元 |

在「我的应用」打开桌宠，或将它加入播放集、启用并加载。单击互动，按住拖动，右键可切换置顶、返回主窗口或关闭。主窗口最小化时桌宠继续显示，关闭主窗口或停用 Mod 时桌宠同步退出。手动关闭后可从工作区重新打开。每个 Mod 最多一个桌宠窗口，同时最多 8 个。加载的播放集在下次启动恢复成功时也会恢复桌宠。

当窗口已打开时，Mod 返回的 `text` 会显示在气泡中，最多显示 48 个 UTF-16 代码单元。
