<p align="center">
  <img src="./assets/ncnn.svg" width="92" alt="ncnn">
</p>

<h1 align="center">NCNN Studio</h1>

<p align="center">
  <b>在本机运行 ncnn 模型，把多个 Mod 连成一张蓝图。</b><br>
  Windows x64 · 内置 CPU 推理 · 可选 Vulkan / CUDA · 无需 Python
</p>

<p align="center">
  <a href="https://github.com/GIBEREZ/ncnn-studio/stargazers"><img src="https://img.shields.io/github/stars/GIBEREZ/ncnn-studio?style=flat" alt="Stars"></a>
  <a href="https://github.com/GIBEREZ/ncnn-studio/releases/latest"><img src="https://img.shields.io/github/v/release/GIBEREZ/ncnn-studio" alt="Release"></a>
  <a href="https://github.com/GIBEREZ/ncnn-studio/releases"><img src="https://img.shields.io/github/downloads/GIBEREZ/ncnn-studio/total" alt="Downloads"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/github/license/GIBEREZ/ncnn-studio" alt="License"></a>
</p>

<p align="center">
  <a href="https://github.com/GIBEREZ/ncnn-studio/releases/download/v0.1.0/NCNN-Studio-0.1.0-x64-Setup.exe"><b>下载 Windows x64 安装包</b></a> ·
  <a href="https://github.com/GIBEREZ/ncnn-studio/releases/tag/v0.1.0">发行说明</a> ·
  <a href="./docs/guide.zh.md">使用手册</a> ·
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
- 🔗 **用蓝图连接 Mod**。把一个输出接到多个输入，调整参考素材的顺序，随时查看中间结果。
- 📦 **在本机管理模型**。代码和权重分别放进同一数字 ID 的 `mod_<ID>` 与 `model_<ID>` 文件夹。会话、蓝图和默认输出保存在程序旁的 `library/`。

## 🔥 版本动态

**[v0.1.0](https://github.com/GIBEREZ/ncnn-studio/releases/tag/v0.1.0)** 首次独立发布，提供 Windows 桌面端、离线创意工坊、Mod SDK 和蓝图编辑器。Steam 创意工坊已保留接口，尚未接入在线服务。

## 快速开始

1. 下载 [Windows x64 安装包](https://github.com/GIBEREZ/ncnn-studio/releases/download/v0.1.0/NCNN-Studio-0.1.0-x64-Setup.exe)，选择当前用户可写的目录。本版未签名，可用 [SHA256SUMS.txt](https://github.com/GIBEREZ/ncnn-studio/releases/download/v0.1.0/SHA256SUMS.txt) 核对文件。
2. 打开 **模型库**，选择 ncnn 文本格式的 `.param` 和配套的 `.bin` 权重。第一次建议使用单输入、单输出模型。
3. 在 **工作台** 选中模型，设置输入形状，按 **Ctrl+Enter** 运行。图片默认按 RGB 分通道排列并缩放到 0–1。模型需要其他预处理时，可以用 Mod 处理输入。

<details>
<summary>查看首次启动时的 CPU 工作台</summary>

![内置 CPU 环境下的 NCNN Studio 工作台](./docs/ui/home.png)

</details>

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

- [使用和开发手册](./docs/guide.zh.md) · SDK 接入、播放集、存储与升级
- [Mod SDK](./packages/sdk/index.d.ts) · [蓝图类型](./packages/protocol/blueprint.ts) · [命令行工具](./packages/cli/index.ts)
- [MiniMax H3 Vulkan 示例 Mod](./packages/mods/mod_17757120441093120676) · 工作区界面和项目清单

## 致谢

NCNN Studio 基于 [Tencent/ncnn](https://github.com/Tencent/ncnn) 和 [GIBEREZ/ncnn-cuda](https://github.com/GIBEREZ/ncnn-cuda) 构建。可选视频项目来自 [nihui/h3-ncnn-vulkan](https://github.com/nihui/h3-ncnn-vulkan)。

NCNN Studio 使用 [BSD 3-Clause 许可证](./LICENSE)。[ncnn 图标与库](./assets/NCNN-LICENSE.txt)、第三方组件和模型权重沿用各自的许可证。
