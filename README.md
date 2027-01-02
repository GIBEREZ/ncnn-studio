<p align="center">
  <img src="./assets/ncnn.svg" width="92" alt="ncnn">
</p>

<h1 align="center">NCNN Studio</h1>

<p align="center">
  <b>在本机运行 ncnn 模型，用 TypeScript 开发 Mod，再用蓝图把多个 Mod 连起来。</b><br>
  Windows x64 · 内置 CPU 推理 · 可选 Vulkan / CUDA · 无需 Python
</p>

<p align="center">
  <a href="https://github.com/GIBEREZ/ncnn-studio/stargazers"><img src="https://img.shields.io/github/stars/GIBEREZ/ncnn-studio?style=flat" alt="Stars"></a>
  <a href="https://github.com/GIBEREZ/ncnn-studio/releases/latest"><img src="https://img.shields.io/github/v/release/GIBEREZ/ncnn-studio" alt="Release"></a>
  <a href="https://github.com/GIBEREZ/ncnn-studio/releases"><img src="https://img.shields.io/github/downloads/GIBEREZ/ncnn-studio/total" alt="Downloads"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-PolyForm%20Noncommercial-555" alt="License"></a>
</p>

<p align="center">
  <a href="https://github.com/GIBEREZ/ncnn-studio/releases/download/v0.1.3/NCNN-Studio-0.1.3-x64-Setup.exe"><b>下载 Windows x64 安装包</b></a> ·
  <a href="https://github.com/GIBEREZ/ncnn-studio/releases/tag/v0.1.3">发行说明</a> ·
  <a href="./docs/guide.zh.md">Mod 开发指南</a> ·
  <a href="./docs/ui-api.zh.md">UI 接入 API</a> ·
  <a href="./README.en.md">English</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/ui/h3-dark.png">
    <img src="./docs/ui/h3-light.png" width="900" alt="MiniMax H3 Vulkan 工作区，显示纸船视频、资源监控和生成参数">
  </picture><br>
  <sub>在 MiniMax H3 Vulkan 工作区回放本地生成的纸船视频。示例项目与权重单独下载。</sub>
</p>

## 为什么用 NCNN Studio？

- ⚡ **从 CPU 开始**。导入 `.param` 和 `.bin`，拖入图片或输入张量，在会话里查看结果。
- 🧩 **每个 Mod 一个工作区**。同一个 Mod 的会话收在一起。常用组合可以保存成播放集，排在最前面的 Mod 优先。
- 🎛️ **切换播放集**。首次启动使用「默认播放集」，未启用任何项目时可直接推理。选择或编辑播放集后，点击「加载该播放集」使配置生效，或点击「启动播放集」同时进入工作台。重启后会恢复上次成功加载的配置。
- 📋 **管理播放集**。点击「添加 Mod 或模型」按名称勾选本机内容。拖动条目调整优先级，使用右侧开关启用或关闭。「导出清单」只将播放集名称、ID、完整顺序和开关状态写入 `.nplay`，已关闭和搜索隐藏的条目都会保留。导入时按 ID 匹配，缺失的 Mod 和模型需另行安装。
- 🔗 **用蓝图连接 Mod**。把一个输出接到多个输入，调整参考素材的顺序，随时查看中间结果。
- 📦 **在本机管理模型**。代码和权重分别放进同一数字 ID 的 `mod_<ID>` 与 `model_<ID>` 文件夹。会话、蓝图和默认输出保存在程序旁的 `library/`。

## 用 Codex 调用本地工具

MCP 服务默认关闭。开启后，Studio 默认会在每次提交推理任务前请求确认。使用云端 Agent 时，工具说明、共享素材名称和任务结果可能会发送给服务商。

1. 在 **我的应用 → 导入应用包** 导入可信的 Mod，或按[开发指南](./docs/guide.zh.md)在本地发布问候工具。
2. 在 **播放集** 勾选并启用 Mod，点击 **加载该播放集**。Studio 从参数和蓝图端口生成 MCP 工具。开发者无需编写 Agent 专用代码。
3. 在 **Agent 集成** 开启 MCP 服务，点击 **测试连接** 和 **接入 Codex**。保持 Studio 运行，在新 Codex 会话里试试「请列出 ncnn_studio 当前可用的工具」。
4. 想发布整张蓝图，可在 **Agent 集成 → 蓝图工具** 选择已保存的版本。详见 [Codex 接入和权限](./docs/ui-api.zh.md#codex-与-mcp) 与 [统一组件协议](./docs/ui-api.zh.md#统一组件协议-v1)。

<details>
<summary>查看 Agent 集成</summary>

![Agent 集成和自动生成的工具清单](./docs/ui/agent.png)

</details>

## 🔥 版本动态

**[v0.1.3](https://github.com/GIBEREZ/ncnn-studio/releases/tag/v0.1.3)** · [下载最新版](https://github.com/GIBEREZ/ncnn-studio/releases/latest)

在播放集中按名称勾选 Mod 和模型，拖动调整优先级，逐项启用或关闭。加载后，Studio 会为已启用的 Mod 自动生成 MCP 工具，供 Codex 调用。整张蓝图也可以单独发布为工具。查看[完整更新说明](./docs/releases/v0.1.3.md)。Steam 创意工坊尚未接入在线服务。

## 快速开始

### 运行模型

1. 下载 [Windows x64 安装包](https://github.com/GIBEREZ/ncnn-studio/releases/download/v0.1.3/NCNN-Studio-0.1.3-x64-Setup.exe)，选择当前用户可写的目录。本版未签名，可用 [SHA256SUMS.txt](https://github.com/GIBEREZ/ncnn-studio/releases/download/v0.1.3/SHA256SUMS.txt) 核对文件。
2. 打开 **模型库**，选择 ncnn 文本格式的 `.param` 和配套的 `.bin` 权重。第一次建议使用单输入、单输出模型。
3. 在 **工作台** 选中模型，设置输入形状，输入数据或拖入图片，按 **Ctrl+Enter** 运行。图片默认按 RGB 分通道排列并缩放到 0–1。模型需要其他预处理时，可以用 Mod 处理输入。

<details>
<summary>查看首次启动时的 CPU 工作台</summary>

![内置 CPU 环境下的 NCNN Studio 工作台](./docs/ui/home.png)

</details>

### 开发第一个 Mod

打开 **开发者中心**，跟着 [Mod 开发指南](./docs/guide.zh.md) 做一个问候工具。这个示例无需模型，也不用额外安装开发工具。

示例在 `manifest.json` 中定义问候语下拉框，在 `main.ts` 中用 `ctx.fields.greeting` 读取选项并返回会话文字。要添加滑块、复选框或蓝图端口，请参阅 [UI 接入 API](./docs/ui-api.zh.md)。

## 支持的工作方式

| 用途 | 需要准备 | 入口 |
| --- | --- | --- |
| 直接推理 | 内置 CPU 运行时和自己的模型 | 工作台 |
| GPU 推理 | 兼容的 Vulkan 或 CUDA SDK 和适配器 | 推理环境 |
| 本地 Mod | 来源可信的 `.napp` 包或本地项目 | 创意工坊 |
| MiniMax H3 Vulkan | 独立的 Vulkan 程序、显卡和权重 | 创意工坊 → MiniMax H3 Vulkan |

### 生成一段视频

在 **创意工坊** 的 MiniMax H3 Vulkan 卡片上点击 **拉取项目**，获取 [nihui 的上游项目](https://github.com/nihui/h3-ncnn-vulkan)。打开 **模型管理**，导入本地权重，或从魔搭、Hugging Face 下载所选模式的文件。安装包只登记示例入口和下载清单。

任务中心右上角的 **CPU FP32** 控制通用 ncnn 推理。H3 节点单独调用 `h3-ncnn-vulkan.exe`，默认自动选择 Vulkan 显卡，也可以在节点属性里指定 GPU。勾选「只预估内存」时会跳过视频生成。

选择文生视频、图生视频或多模态参考，按需添加 LoRA，指定输出目录。生成时可以在工作区查看 CPU、GPU、内存和硬盘占用。

### 用第一个镜头引导下一个镜头

打开 **任务中心**，按 **Ctrl+D** 复制 H3 节点，把第二个节点切换到 **多模态参考**。将第一个节点的 **成片** 接到第二个节点的 **参考视频**。右键节点标题可以修改各自的参数。把两个镜头连到同一个 **结果预览**，即可切换查看。

<p align="center">
  <img src="./docs/ui/blueprint.png" width="900" alt="蓝图中两个 H3 节点相连，共用结果预览，右侧显示当前节点属性"><br>
  <sub>新节点继承工作区参数。每个镜头的提示词、参考素材和输出设置可以独立修改。</sub>
</p>

## 从源码构建

Windows x64 开发环境需要 Node.js 24、pnpm 11、CMake、Visual Studio C++ 工具和 Rust MSVC 工具链。将两个仓库放在同级目录，或用 `NCNN_SOURCE_DIR` 指向已有的 ncnn 源码目录。

```powershell
git clone --recursive https://github.com/GIBEREZ/ncnn-cuda.git
git clone https://github.com/GIBEREZ/ncnn-studio.git
cd ncnn-studio
pnpm install --frozen-lockfile
pnpm exec install-electron
pnpm native
pnpm dev
```

运行 `pnpm check` 检查类型。运行 `pnpm dist` 在 `release/` 下生成 Windows 安装包。

## 文档

- [Mod 开发指南](./docs/guide.zh.md) · 创建、调试、调用模型和打包分享
- [UI 接入 API](./docs/ui-api.zh.md) · 布局、控件、输入输出和蓝图端口
- [SDK 类型](./packages/sdk/index.d.ts) · [清单定义](./packages/protocol/index.ts) · [蓝图类型](./packages/protocol/blueprint.ts) · [命令行工具](./packages/cli/index.ts)
- [MiniMax H3 Vulkan 示例 Mod](./packages/mods/mod_17757120441093120676) · 工作区界面和项目清单

## 致谢

NCNN Studio 基于 [Tencent/ncnn](https://github.com/Tencent/ncnn) 和 [GIBEREZ/ncnn-cuda](https://github.com/GIBEREZ/ncnn-cuda) 构建。可选视频项目来自 [nihui/h3-ncnn-vulkan](https://github.com/nihui/h3-ncnn-vulkan)。

## 授权方式

Studio 主程序采用 **PolyForm Noncommercial 1.0.0**，源码公开。下表列出常见用途，许可全文和适用范围见根目录 [LICENSE](./LICENSE)。

| 使用场景 | 授权方式 |
| --- | --- |
| 个人学习、娱乐 | 免费 |
| 非商业科研、教学 | 免费 |
| 社区非商业开发及分享免费 Mod | 免费 |
| 企业内部商业生产 | 需要商业授权 |
| 基于 Studio 提供收费服务 | 需要商业授权 |
| 二次开发 Studio 并商业销售 | 需要商业授权 |
| 商业发行独立 Mod | 开发者政策另行制定 |

PolyForm 对教育机构、公共研究机构等列明的组织另有明确许可。超出免费许可范围的用途，请在使用前通过[项目主页](https://github.com/GIBEREZ/ncnn-studio)联系 GIBEREZ，取得书面商业授权。

[Mod SDK](./packages/sdk) 保留 BSD-3-Clause，允许商用。独立 Mod 的许可由作者决定。使用 Studio 主程序开发、运行或捆绑销售时，仍需遵守主程序许可。ncnn、猫咪图标、H3、模型权重及其他第三方资源沿用各自许可。
