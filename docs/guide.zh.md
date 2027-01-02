# Mod 开发指南

一个 Mod 需要两个文件。`manifest.json` 定义界面和权限，`main.ts` 处理输入并返回结果。

## 1. 做一个问候工具

打开「开发者中心」，把下面的内容分别粘贴到同名标签页。如果要保留当前草稿，先点「导出」。

**manifest.json**

`id` 用小写字母开头，只用小写英文字母、数字、点、短横线和下划线，例如 `local.hello`。

```json
{
  "id": "local.hello",
  "name": "问候工具",
  "version": "1.0.0",
  "author": "Local",
  "license": "MIT",
  "sdkVersion": 1,
  "mode": "chat",
  "permissions": [],
  "placeholder": "输入名字",
  "fields": [
    { "key": "greeting", "label": "问候语", "type": "select", "options": ["你好", "早上好"] }
  ]
}
```

示例中的 `license` 会在卡片上显示为「Local · v1.0.0　MIT」。请按你的 Mod 实际采用的许可证填写，未确定时可留空。详见 [Mod 许可证字段](ui-api.zh.md#mod-许可证)。

**main.ts**

```ts
export default function run(ctx: StudioInput): StudioResult {
  const name = ctx.prompt.trim() || '世界'
  return { text: `${ctx.fields.greeting}，${name}！` }
}
```

先点「检查」，再点「调试」。打开「参数设置」，把问候语改成「早上好」。输入「小林」，按 **Ctrl + Enter**。你会看到「早上好，小林！」。

如果提示选择推理环境，在「推理环境」里选通过自检的 CPU。这个示例无需导入模型。

## 2. 发布或分享

- **本地发布**　把 Mod 放进本地工坊。确认权限后，在「我的应用」里打开。
- **导出**　生成 `.napp` 文件。其他人可在「我的应用」里点「导入应用包」。
- **更新**　保留 `id`，把 `version` 改成更高的三段式版本号，例如 `1.0.1`。

`.napp` 只包含清单、源码和校验文件。模型权重单独分发。

## 3. 调用模型（可选）

下面的例子读取图片，显示第一个输出的形状和前 8 个数值。请选用单输入、接收 224 × 224 RGB 图片的模型。

1. 在「模型库」导入模型的 `.param` 和 `.bin`。
2. 把上例的 `id` 改成 `local.image`，`name` 改成「图片推理」。将 `permissions` 改为 `["image", "inference"]`。可以删掉 `placeholder` 和 `fields`。
3. 用下面的代码替换 `main.ts`。点「调试」，选择模型，添加图片并运行。

```ts
export default async function run(ctx: StudioInput, studio: Studio): Promise<StudioResult> {
  if (!ctx.image) return { text: '请先添加图片' }
  await studio.progress('正在推理')
  const [out] = await studio.infer({
    inputs: { '': { image: true, width: 224, height: 224 } }
  })
  const values = await studio.read(out.handle, 0, 8)
  return { text: `形状 ${out.shape.join(' × ')}\n数值 ${values.join(', ')}` }
}
```

空输入名 `''` 使用第一个输入。省略 `outputs` 时只取第一个输出。图片默认按 RGB 分通道排列，像素值除以 255。请按模型要求调整尺寸、`color`、`mean` 和 `scale`。各通道先减去对应的均值，再乘以 `scale`。

## 4. 用命令行打包（可选）

安装 Node.js 和 pnpm 后，在仓库根目录运行以下命令。

```sh
pnpm install
pnpm studio init hello
```

把问候工具的清单和代码分别写入 `hello/manifest.json` 和 `hello/main.ts`，再运行以下命令。

```sh
pnpm studio check hello
pnpm studio pack hello hello.napp
pnpm studio inspect hello.napp
```

`check` 会检查 TypeScript 类型和应用包。`pack` 不会覆盖已有文件。

## 常用 SDK

Mod 在 QuickJS 沙箱里运行，不能访问 Node.js、Electron 或网页 DOM。SDK 调用要按顺序逐个 `await`。完整类型见「开发者中心 → SDK」。

| 调用 | 用途 | 所需权限 |
| --- | --- | --- |
| `studio.progress(text)` | 更新任务进度，最多 240 个字符 | 无 |
| `studio.infer({ inputs, outputs })` | 运行模型，返回输出数组 | `inference` |
| `studio.read(handle, offset, count)` | 从指定位置读取张量，单次最多 65,536 个数值 | 持有本次运行的句柄 |
| `studio.set(key, value)` | 保存字符串，草稿和已安装版本分开存储 | `storage` |
| `studio.get(key)` | 读取字符串，找不到时返回 `null` | `storage` |

调用 `infer` 时默认使用当前模型。要指定其他模型，请先把模型 ID 加入清单的 `models`，再通过 `model` 传入该 ID。

## 接入 Agent

上面的问候工具可以直接供 Codex 调用。将它加入播放集、启用并加载，然后按照 [Codex 与 MCP](ui-api.zh.md#codex-与-mcp) 开启服务。使用 `pnpm studio describe hello` 可在打包前检查参数、默认值和工具名。开发者只需维护组件声明和一个运行函数。更多示例见 [统一组件协议 v1](ui-api.zh.md#统一组件协议-v1)。

在 Codex 中让问候工具向小林说早上好。调用时传入 `{"prompt":"小林","greeting":"早上好"}`，在 Studio 确认后，用返回的 `taskId` 调用 `studio_task` 查看结果「早上好，小林！」。
