<p align="center">
  <img src="./assets/ncnn.svg" width="92" alt="ncnn">
</p>

<h1 align="center">NCNN Studio</h1>

<p align="center">
  <b>Run ncnn models locally and connect Mods in a visual workflow.</b><br>
  Windows x64 · CPU included · Optional Vulkan / CUDA · No Python required
</p>

<p align="center">
  <a href="https://github.com/GIBEREZ/ncnn-studio/stargazers"><img src="https://img.shields.io/github/stars/GIBEREZ/ncnn-studio?style=flat" alt="Stars"></a>
  <a href="https://github.com/GIBEREZ/ncnn-studio/releases/latest"><img src="https://img.shields.io/github/v/release/GIBEREZ/ncnn-studio" alt="Release"></a>
  <a href="https://github.com/GIBEREZ/ncnn-studio/releases"><img src="https://img.shields.io/github/downloads/GIBEREZ/ncnn-studio/total" alt="Downloads"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/github/license/GIBEREZ/ncnn-studio" alt="License"></a>
</p>

<p align="center">
  <a href="https://github.com/GIBEREZ/ncnn-studio/releases/download/v0.1.0/NCNN-Studio-0.1.0-x64-Setup.exe"><b>Download for Windows x64</b></a> ·
  <a href="https://github.com/GIBEREZ/ncnn-studio/releases/tag/v0.1.0">Release notes</a> ·
  <a href="./docs/guide.zh.md">User guide (中文)</a> ·
  <a href="./README.md">简体中文</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/ui/h3-dark.png">
    <img src="./docs/ui/h3-light.png" width="900" alt="MiniMax H3 Vulkan workspace with a paper boat video, system meters and generation settings">
  </picture><br>
  <sub>Playing a locally generated clip in MiniMax H3 Vulkan. The example project and its weights are separate downloads.</sub>
</p>

## Why NCNN Studio?

- ⚡ **Start on the CPU.** Import a `.param` and `.bin` pair, drop in an image or enter a tensor, and inspect the result in a session.
- 🧩 **Give each Mod a workspace.** Switch between projects without mixing their conversations. Save a group of Mods as a playset and put the highest priority one first.
- 🔗 **Connect Mods with Blueprints.** Feed one output to several inputs, reorder references and inspect intermediate results without writing glue code.
- 📦 **Keep your models local.** Code and weights live in separate folders with matching numeric IDs. Sessions, graphs and default outputs stay beside the app in `library/`.

## 🔥 News

**[v0.1.0](https://github.com/GIBEREZ/ncnn-studio/releases/tag/v0.1.0)** brings the Windows desktop app, local Workshop, Mod SDK and Blueprint editor together in the first standalone release. The interface is in Simplified Chinese. Steam Workshop integration is still in development.

## Quick Start

1. Download the [Windows x64 installer](https://github.com/GIBEREZ/ncnn-studio/releases/download/v0.1.0/NCNN-Studio-0.1.0-x64-Setup.exe) and choose a writable folder. This build is unsigned. Compare the file's SHA-256 with [SHA256SUMS.txt](https://github.com/GIBEREZ/ncnn-studio/releases/download/v0.1.0/SHA256SUMS.txt).
2. Open **模型库** (Model Library). Choose an ncnn text `.param` file and its matching `.bin` weights. Start with a single-input, single-output model.
3. In **工作台** (Workbench), select the model, set the input shape and press **Ctrl+Enter**. For images, the default input is planar RGB scaled to 0–1. Use a Mod if your model needs different preprocessing.

<details>
<summary>Show the default CPU workspace</summary>

![NCNN Studio on first launch with the CPU backend](./docs/ui/home.png)

</details>

## Supported Workflows

| Workflow | What you need | Where to start |
| --- | --- | --- |
| Direct ncnn inference | Built-in CPU runtime and your own model | 工作台 |
| Accelerated inference | Compatible Vulkan or CUDA SDK and adapter | 推理环境 |
| Local Mods | A trusted `.napp` package or a local project | 创意工坊 |
| MiniMax H3 Vulkan | Separate Vulkan engine, GPU and weights | 创意工坊 → MiniMax H3 Vulkan |

### Generate a video

In **创意工坊**, choose **拉取项目** on the MiniMax H3 Vulkan card to fetch [nihui’s project](https://github.com/nihui/h3-ncnn-vulkan). Open **模型管理** to import weights or download the files for your mode from ModelScope or Hugging Face. The installer includes only the catalog entry for this example.

The **CPU FP32** selector in Task Center controls general ncnn inference. H3 runs its own `h3-ncnn-vulkan.exe` and selects a Vulkan device automatically by default. You can override the GPU in the H3 node settings. Memory estimation skips video generation.

Choose text, keyframes or multimodal references. You can add LoRAs, select an output folder and check the memory estimate before rendering. The workspace shows CPU, GPU, memory and disk usage during the run.

### Use one shot as a reference for the next

Open **任务中心** (Task Center). Duplicate the H3 node with **Ctrl+D**, set the second node to **多模态参考**, and connect the first node’s **成片** output to **参考视频**. Right-click a node title to edit its settings. Connect both clips to **结果预览** to compare them.

<p align="center">
  <img src="./docs/ui/blueprint.png" width="900" alt="Two H3 nodes connected in the Blueprint editor with a shared preview and independent properties"><br>
  <sub>Each node starts with the workspace settings and keeps its own prompt, references and output options.</sub>
</p>

## Build from Source

On Windows x64, install Node.js 24, pnpm 11, CMake, Visual Studio with C++ tools and Rust with the MSVC toolchain. Clone the two repositories side by side, or set `NCNN_SOURCE_DIR` to an existing ncnn source tree.

```powershell
git clone --recursive https://github.com/GIBEREZ/ncnn-cuda.git
git clone https://github.com/GIBEREZ/ncnn-studio.git
cd ncnn-studio
pnpm install --frozen-lockfile
pnpm exec install-electron
pnpm native
pnpm dev
```

Run `pnpm check` for type checking or `pnpm dist` to build the Windows installer under `release/`.

## Documentation

- [User and developer guide (中文)](./docs/guide.zh.md) · SDK setup, playsets, storage and upgrades
- [Mod SDK](./packages/sdk/index.d.ts) · [Blueprint types](./packages/protocol/blueprint.ts) · [CLI](./packages/cli/index.ts)
- [Example Mod](./packages/mods/mod_17757120441093120676) · MiniMax H3 Vulkan workspace and manifest

## Credits

Built on [Tencent/ncnn](https://github.com/Tencent/ncnn) and [GIBEREZ/ncnn-cuda](https://github.com/GIBEREZ/ncnn-cuda). The optional video project uses [nihui/h3-ncnn-vulkan](https://github.com/nihui/h3-ncnn-vulkan).

NCNN Studio is distributed under the [BSD 3-Clause License](./LICENSE). The [ncnn logo and library](./assets/NCNN-LICENSE.txt), third-party components and model weights retain their respective licenses.
