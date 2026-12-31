# NCNN Studio 0.1.0 · Windows x64
离线 Electron 工作台，面向本地 NCNN 编译包和社区应用。

## 首次运行

直接运行 `release/0.1.0/win-unpacked/NCNN Studio.exe`（保留旁边全部文件），或安装 `release/0.1.0/NCNN-Studio-0.1.0-x64-Setup.exe`。无需登录、联网或安装 Python。内置 CPU 自检成功后默认进入空工作台。安装包只提供通用运行时和宿主接口。离线工坊内置 MiniMax H3 Vulkan 示例卡片。拉取项目、下载权重或更新 SDK 时才需要网络。

1. **选择环境**。打开「推理环境」。可继续使用内置 CPU，选择「下载预编译包」或「添加本地 SDK」，或将自己信任的 ABI 1 适配器 DLL 接入运行时。环境通过检查后，在设备列表选择需要的 CPU、CUDA 或 Vulkan。顶部设备按钮可以随时切换。
2. **导入模型**。在「模型库」选 NCNN 文本 .param，自动配对同名 .bin，或另选权重。模型会复制到本机并按内容校验。模型 ID、节点、保存路径和内容指纹可在详情中查看。在设置页可以整体迁移工坊目录。
3. **运行**。直接推理适合单输入单输出模型。数值按空格、英文逗号或中文逗号分隔。形状顺序为 w、h、c 或 w、h、d、c。设置按钮可指定节点和形状。默认图片按 RGB 平面排列并除以 255，指定宽高时直接缩放。根据训练约定使用 SDK 调整通道、均值和比例。不要把通用预处理用于需要特殊输入的模型。
4. **使用应用**。在「创意工坊」导入本地 .napp，确认来源、权限及依赖，在「我的应用」打开。应用支持会话、独立窗口、完整工作区。支持直接拖入图片、贴图、添加音频或停止在指定本地视频帧上进行推理。媒体格式以 Electron 实际可解码格式为准。
5. **保存**。会话自动保存，可导出文本记录和单独的 PNG。任务中心可查看、取消、优先排队、释放空闲模型。快捷键为 Ctrl+Enter 运行、Ctrl+N 新会话、Ctrl+B 切换侧栏。标题栏提供文件、编辑、视图、帮助菜单。可用 Alt+← 和 Alt+→ 切换访问过的页面与会话，拖动窗口栏空白处移动窗口。

## 侧栏工作区

「工作区」按 Mod 归类会话。同一 Mod 的不同版本共用一组记录，点文件夹图标可以折叠或展开，点名称进入最近一次会话。点标题右侧的「＋」在该组新建会话。工作台中的「新建会话」和 Ctrl+N 跟随当前工作区。点侧栏「工作台」可返回直接推理。

播放集会话按播放集名称分组，直接推理的会话单独列出。已停用或卸载 Mod 的历史记录仍可打开。任务运行时，会话标题右侧显示进度图标。

## 任务中心 · 蓝图

打开「任务中心」，有 H3 时会看到「文本输入 → MiniMax H3 Vulkan → 结果预览」。首次画布可直接编辑。只有点击「运行蓝图」才会提交任务。点左上角蓝图名管理、新建、重命名或删除蓝图。编辑按蓝图自动保存在安装目录的 `library/studio.sqlite` 中。删除蓝图保留任务结果。

- **添加和移动**。右键空白处或点「添加组件」，搜索已启用的 Mod。拖动组件标题移动，拖空白处平移，滚轮以指针为中心缩放，F 适应画布。Delete 删除所选组件或连线，Ctrl+Z 和 Ctrl+Y 撤销及重做。
- **组件属性**　右键节点标题、点齿轮，或选中组件后点击工具栏的「属性」。可修改节点名称，用 Ctrl+D 复制组件及参数，副本不带原连线。在右侧窗口切换「属性」「输入」「输出」。配置自动保存，可撤销。右键输入端口可直接选择上游。图片、音频和视频输入组件可重复添加，每个组件单独选择文件。蓝图保留本机文件引用，移动文件后需要重新选择。
- **输出设置**　右键输出端口可以改名、指定收集方式或连接下游。默认显示没有下游的输出。可以始终收集中间值，也可以只往下游传递。重命名只更改显示名，SDK 键名保持不变。
- **连线**　拖动端口或依次点击两个端口，可正向或反向连接。一个输出可接多个输入。Mod 的自由文本输入、H3 的关键帧和参考素材，以及结果预览，允许同一端口接多条线。在「输入」中上移来源调整顺序。提示词按顺序换行拼接，同类素材优先使用连线。其他单值端口重新连接会替换旧线。右键连线断开，Esc 取消连线。
- **运行**。每张图最多 48 个组件、192 条线。图中所有组件按依赖顺序各运行一次，包含未连接的组件。连线决定先后，位置不影响顺序。独立分支按添加顺序调度。检查依赖、冲突和类型，拒绝循环。失败或取消会停止后续组件。播放集的优先级和资源覆盖规则独立生效。
- **结果**。右下角查看本次进度和结果，或在「任务列表」查看历史、调整排队优先级、取消任务和清理记录。张量显示形状和前 32 个元素，传递到下游的仍是完整张量。多张图像输出保留首张预览，其他图像列出形状。结果最多展示 96 项及 262144 个字符。
- **H3 属性**　同一张蓝图可放多个 H3 节点，按依赖顺序依次执行。每个节点独立保留参数、输出目录和成片。新节点继承工作区配置，之后独立保存。可以重新继承，或在属性中设置权重、LoRA、参考素材、尺寸、帧数、种子、采样点、格式、GPU、预算和输出目录。输出目录默认跟随工作区。选择「只预估内存」会关闭成片端口。生成信息和成片均可连入预览。可以将上游的「成片」连到下游多模态参考的「参考视频」。运行结果可切换节点并单独播放或另存成片。后续节点失败或取消时保留已完成的输出。
- **生成模式**　节点下拉框可直接切换。文生视频使用提示词。图生视频可按顺序接入多张关键帧和一段音频。多模态参考支持最多 9 张图片、3 段音频、3 段视频。素材可来自独立输入节点、上游 Mod 的图像输出或属性里的手选文件。切换模式时自动断开不适用的线，Ctrl+Z 可恢复。

### Mod 作者接入蓝图

旧版 Mod 自动暴露 `prompt`、清单 `fields` 和有权限的图片输入。默认输出为 `text`，带推理权限时还有 `tensor` 和 `image`。只连接实际返回的端口。需要自定义时，在「开发者中心 → 蓝图接口」编辑并写入清单，再修改 `main.ts`。自定义输入或输出会替换对应一侧的自动端口。`manifest.json` 的 `blueprint` 字段示例如下。

```json
{
  "inputs": [
    { "key": "scene", "label": "画面", "type": "text", "required": true },
    { "key": "steady", "label": "固定镜头", "type": "boolean" }
  ],
  "outputs": [
    { "key": "caption", "label": "提示词", "type": "text", "required": true }
  ]
}
```

```ts
export default function run(ctx: StudioInput): StudioResult {
  const scene = String(ctx.inputs?.scene ?? ctx.prompt)
  const text = ctx.inputs?.steady ? scene + '，固定镜头' : scene
  return { text, outputs: { caption: text } }
}
```

每侧最多 24 个端口，标识在同一侧唯一，类型支持 `text`、`number`、`boolean`、`image`、`tensor`。蓝图下 `ctx.inputs` 和 `ctx.fields` 接收已解析的输入，`prompt` 端口同步到 `ctx.prompt`。普通工作区没有 `ctx.inputs`，建议保留常规返回值。返回 `outputs` 的同名键优先，其余可使用顶层 `text`、`tensor` 和 `image`。必返或已连接的端口若没有值，执行会报告具体组件和端口。

图像和张量传递本次运行的句柄。用 `studio.read(handle)` 读取数值，或将 `{ handle }` 作为 `studio.infer` 的输入。图像输入需在清单声明 `image` 权限。按连接授权，不向 Mod 传递视频文件路径或授予新的系统权限。每个组件沿用自己的沙箱、存储、推理权限及模型声明。发布新版后沿用同一数字 ID，建议保持端口键名稳定。

## MiniMax H3 Vulkan

创意工坊内置 Studio 官方示例「MiniMax H3 Vulkan」，上游作者 nihui。点击「拉取项目」并确认后，从 [nihui/h3-ncnn-vulkan](https://github.com/nihui/h3-ncnn-vulkan/releases/tag/20261222) 获取对应版本的源码和 Windows x64 引擎，生成本机 SDK 入口。安装包不含该项目的源文件、原生程序、权重或 LoRA。已有项目可以直接点击「载入项目」选择 `mod_17757120441093120676`。原会话和播放集仍按原 ID 关联。

在卡片上点击「模型管理」，可以导入本机权重目录，或从上游指定的 [魔搭](https://www.modelscope.cn/models/nihuisyzl/h3-ncnn) 和 [Hugging Face](https://huggingface.co/nihui-szyl/h3-ncnn/tree/main/h3) 下载。选择文生视频、关键帧视频、多模态参考或完整模型。只补齐缺失文件，保留已有同尺寸文件和其他本地数据。同名文件大小不同会中止，不覆盖。新下载的每个文件都会核对 SHA-256。关闭管理窗口后传输继续，暂停后可再选同一组继续。

1. 将 H3 权重放在与项目同级的 `model_17757120441093120676` 目录，保留 `processor`、`text_encoder`、`transformer`、`vae`、`audio_vae` 等子目录。载入外部项目时，Studio 将项目安装到所选工坊，并引用同级权重，不会重复复制权重。也可在 H3 工作区手动选择权重目录。请单独备份外部权重和素材。
2. 选择文生视频、首尾帧与关键帧或多模态参考。首尾帧支持一张图作为首帧或尾帧，多张图片依次构成多个片段，各片段共用提示词和帧数。可加一段音频。多模态参考支持 9 张图片、3 段视频和 3 段音频，按提示词顺序添加，分别用 `<Picture 1>`、`<Video 1>`、`<Audio 1>` 引用。图片使用 PNG、JPEG 或 WebP，视频使用 VP8/VP9 WebM 或 MKV，音频使用 PCM WAV 或受支持的 WebM、MKV 音轨。
3. 「添加 LoRA」选择兼容的外部 `.safetensors`，可分别开关、设置强度、移除。保留适配器原文件名和父目录名。权重根目录旁若有 `adapters/pi_h3_2step_adapter/diffusion_pytorch_model.safetensors` 或对应四步文件，文生视频和关键帧模式会显示快捷按钮，点击后才启用。π-H3 强度为 1，采样点填 0 由引擎自动选择。普通采样点包含终点，50 个点对应 49 次前向。
4. 建议先选 256 × 160、22 帧、WebM，填写镜头和声音描述，点「预估内存」。资源栏每秒更新系统 CPU、GPU、内存及数据盘的空间和读写。NVIDIA 显示活跃显卡的利用率及显存，多卡取最忙的一张。其他设备使用 Windows GPU 引擎计数器，读数不可用时显示横线。设备与内存预算中的 GPU 是 H3 的 Vulkan 序号，-1 自动选择，与普通模型的 SDK 环境分开。显存及内存预算单位为 MiB，0 为自动。权重分页可能临时占用数十 GiB 硬盘，需留出余量。
5. Ctrl+Enter 生成。采样期间显示真实阶段与时间。H3 在解码阶段才写入视频，WebM 有足够可解码数据时可开始预览，短片可能在封装后才出现。完片自动静音循环，可用播放器打开声音、暂停和拖动。MKV 为无损 VP9 RGB 和浮点 PCM，封装后尝试播放，解码兼容性取决于 Electron，可另存后使用外部播放器。生成记录保留参数和生成时使用的输出位置。
6. 在「生成参数 → 输出文件夹」点击「更改」选择成片保存目录，默认使用程序旁的 `library/outputs`。「打开」查看当前目录，「恢复默认」切回默认位置。选择会跨会话和重启保留，只影响新加入队列的 WebM 和 MKV 任务，包括播放集中的 H3。原有视频不会移动，预览下方的「打开视频位置」始终指向该成片。磁盘断开或目录不可写时请重新选择。删除会话会删除默认目录里的对应视频，自选目录中的成片会保留。
7. H3 可加入播放集。按顺序运行，第一位启用的提供者占用同名资源。`h3.prefix` 和 `h3.suffix` 拼接提示词，`h3.prompt-source` 填排在 H3 前面的 Mod 的数字 ID 字符串，取其文本作为主体。其他 Mod 不获得 H3 文件路径、视频字节或启动进程权限。H3 独占本机推理队列，长时间生成不占用沙箱脚本的超时额度。

## 官方预编译包

首次启动默认使用内置 CPU。打开「推理环境 → 下载预编译包」即可离线浏览内置清单。只有点击「刷新版本」或「下载」时才会访问 [Tencent/ncnn 官方发布页](https://github.com/Tencent/ncnn/releases/latest)及 GitHub 下载服务。刷新会保留本地已有版本。

- Windows 可选 VS 工具链和静态库、动态库。下载后点「接入 x64」，确认信任后才会提取 x64 文件、构建 Studio 适配器并自检。需要本机已安装 CMake 3.24+ 和兼容的 Visual Studio C++ 工具链。使用 Vulkan 还需要可用的 GPU 驱动。接入后请在「推理环境」手动选择设备，原有默认设备不会自动更改。
- Linux / Ubuntu 按官方提供的发行版本列出。Windows 上只下载并保留原始 ZIP，请在目标 Linux 系统上解压使用。20261020 版提供 Ubuntu 22.04、24.04、26.04，未提供通用 Linux 包。
- 可查看文件大小、下载进度和 SHA-256，下载时可以取消。关闭面板后下载继续。通过校验后点「打开位置」查找 ZIP。已有同名文件会先校验，内容不符时请移走原文件再重试。移除已配置环境会保留原始 SDK。

## 自定义静态库

选择包含 include/ncnn、lib 及 lib/cmake/ncnn/ncnnConfig.cmake 的安装根目录。只有 .lib 不足以构建适配器。需要 Windows x64、CMake 3.24+、配有 C++ 工作负载的 Visual Studio，以及 SDK 对应的依赖。CUDA 环境需要驱动、CUDA Toolkit、cuBLAS、cuDNN，确保 DLL 可搜索。支持当前仓库的 NCNN_STRING、NCNN_STDIO 开启的 Release 安装包。第三方裁剪包不保证兼容。自动构建默认用 MSVC 动态 CRT。对静态 CRT 等特殊配置，可在 Studio 项目目录单独编译后接入 DLL。

```powershell
cmake -S packages/native/adapter -B .local/custom -A x64 -Dncnn_DIR=D:/SDK/install/lib/cmake/ncnn -DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded
cmake --build .local/custom --config Release
```

更换 SDK 后重新选择目录。头文件、库、配置文件、适配器源码和部分工具链环境参与缓存指纹。工具链原地升级可用「重新构建」。新 DLL 先进行设备枚举和 ReLU 前向自检，再启用。GPU 自检表明在所选设备配置下获得正确输出，不能据此推断网络的每层都在该 GPU 执行。FP16、BF16 是存储偏好。输入和回读为 FP32 pack1。量化权重沿用 NCNN 模型语义。暂不支持任意类型的原始整数张量输入输出。

## 离线发布、更新与回退

在「开发者中心」编辑 TypeScript 和 manifest.json。「检查」验证清单和转译语法，「调试」使用隔离草稿空间，「本地发布」写入本机工坊目录，「导出」生成 .napp。发布后修改内容需提升三段式版本号。每次启用都要核对作者和权限。相同 ID 的不同版本共享应用存储和会话，切换版本前核实来源。

「我的应用 → 管理 → 连同模型导出」会为声明了 models 的应用建立新目录。将 .napp 和同目录的 .napp.models 文件夹一起复制到离线设备，再导入 .napp。导入会核对权重指纹、依赖和模型 ID 冲突。也可单独分发 .param 和 .bin。只分享有权再分发的代码及权重。

将新版文件放入作品目录后刷新并订阅，或直接导入新版。在「我的应用 → 管理」里可以停用、选择旧版本、导出、卸载。订阅只作用于本地，不访问网络。桌面程序本身通过新的离线安装包更新。升级前请关闭程序并备份设置页列出的数据目录以及自定义模型目录。

## 安装目录与数据迁移

默认数据目录为 `NCNN Studio.exe` 旁的 `library`，与启动时的工作目录无关。安装时请选择当前账户可写的专用文件夹。数据目录无法写入时会报告错误。开发模式使用项目目录下的 `library`。浏览器缓存等 Electron 运行数据仍由系统用户目录管理。

```text
<安装目录>/
  NCNN Studio.exe
  library/
    studio.sqlite       会话、蓝图、播放集、应用存储、设置和索引
    outputs/            会话图片和输出
    adapters/           本机适配器
    sdks/<版本>/        已下载的 ZIP 和接入时提取的 Windows x64 SDK
    workshop/           默认工坊
      content/          按数字 ID 存放模型和 Mod
    temp/               运行时临时文件
```

首次启动时，如安装目录还没有 `library` 且旧版用户目录 `%APPDATA%\NCNN Studio\library` 存在数据库，程序会备份 SQLite、复制旧内容并校验，完成后启用新目录。大模型需要相应的磁盘空间和复制时间。原目录保留为备份。已有安装目录的数据优先，两个库不会自动合并。之前手动选择的外部工坊继续生效。

请在关闭程序后整体备份 `library` 和外部工坊。本版安装器的卸载流程会保留 `library`。手动删除安装文件夹会同时删除其中的数据。`pnpm dist` 和 `pnpm pack` 使用独立版本目录，同版本再次打包会附加时间戳，保留已有程序和数据。

## 统一内容目录

设置 → 本地存储 → 选择目录。默认在数据目录的 `workshop` 下。选择其他磁盘的父目录时，Studio 创建 `NCNN-Workshop`，复制并校验注册内容及离线收件箱，成功后切换索引，原文件保留作备份。请选择有足够空间的空目标目录。日后恢复数据需要同时备份 SQLite 所在数据目录和自定义工坊根目录。

```text
<工坊根目录>/
  content/
    model_<数字 ID>/model.param
    model_<数字 ID>/model.bin
    mod_<数字 ID>/1.0.0.napp
    mod_<数字 ID>/versions/1.0.0/
    mod_17757120441093120676/    H3 独立项目，含 src、bin 和 SDK 入口
    model_17757120441093120676/  H3 权重
  <作品名>-<版本>.napp          离线收件箱
  <作品名>-<版本>.napp.models/  可选附带权重
```

每个 `mod_<数字 ID>` 配对同一数字 ID 的 `model_<数字 ID>` 权重文件夹。独立导入的普通 NCNN 模型也可单独存在。

`workshopId` 使用十进制字符串，支持 1 至 18446744073709551615，不用 JSON 数值。应用在 manifest.json 中声明。直接导入模型时可以在同目录添加同名描述文件，例如 `face.workshop.json` 写入 `{"workshopId":"123456789"}`。未声明时，Studio 根据模型内容指纹或应用标识生成稳定的本地数字 ID。离线 ID 和包内声明均没有经过平台认证，遇到 ID 冲突会拒绝安装。禁止手动覆盖内容文件。

## 播放集

1. 打开「播放集」并新建。添加多个已安装的 Mod 或模型。拖动行或用上下箭头调整优先级，开关只作用于这套组合。
2. 从上往下解析已启用项。**排第一的优先**。同名参数、资源和模型槽位分别以第一个提供者为准，包括数值 0、false、空字符串。下层只补缺失值。模型本身提供 default 槽位。覆盖明细显示双方。缺少依赖、全局停用或显式不兼容时先修复再启动，程序不会擅自调整顺序。
3. 「启动播放集」校验内容并依次执行每个 Mod 的启动检查，进入统一工作区。模型按需加载。每次提交输入后，所有启用的 Mod 从上至下在独立沙箱运行。本次任务保留入队时的顺序，某项失败会停止后续处理。文本、图像、标注分别优先显示首个提供者的结果，后续文本可以展开。
4. 可以重命名、复制、删除，或导出为 `.nplay`。文件只含名称、播放集标识、作品数字 ID、顺序和开关。导入生成独立副本，缺失的作品会显示在列表，不会自动安装。删除播放集保留作品。

清单可以增加以下字段。下方为字段片段，示例编号仅用于说明格式。

```json
{
  "workshopId": "101",
  "models": ["303"],
  "requires": ["102"],
  "conflicts": ["405"],
  "slots": {"enhance": "303"},
  "resources": {"strength": 0, "smooth": false}
}
```

`models` 列出直接依赖的已安装模型，支持别名或数字 ID。`requires` 要求相应作品在播放集内启用。`conflicts` 声明禁止同时启用的作品。`slots` 指向自身声明的模型，`studio.infer({slot:"enhance", inputs})` 使用胜出的槽位。`ctx.playset` 提供 order、resources、slots、providers 和 results，单独打开应用时为空。可选导出 `activate(ctx: StudioActivation)` 检查组合，不允许访问 SDK。启动检查与任务不共享 JS 全局变量。

在上层返回 `{text:"完成",tensor:output.handle}`，下层可以通过 `ctx.playset?.results["101"]?.tensor` 获取句柄，再交给 `studio.read` 或下次 `studio.infer` 的输入。仅限同一任务。共享文本每项最多 8192 字符。图片和音频原始输入仍需各自声明权限。播放集会分享会话、输入文本、合并字段和显式输出，组合前先确认所有作者可信。

## Steam 创意工坊接口

本版本只完成接口。源码 `packages/steam/index.ts` 定义 WorkshopProvider、SteamClient 和 SteamWorkshop，类型对照 steamworks.js 0.4.0。桌面离线版未注入客户端，没有 AppID，不加载 Steam 原生库。无需自建服务器。真实订阅和发布需另行完成 Steamworks 后台配置、产品资格审核和实机联调。

- browse 按当前 AppID 搜索。subscriptions、subscribe、unsubscribe、download 处理订阅和下载。download 返回 true 只表示请求被接受，后续须等待同一 AppID 和作品 ID 的完成事件。resolveInstalled 仅接受订阅中、已安装且不处于下载或待更新状态的目录。路径由客户端提供，禁止猜测 Steam 库位置。
- `packages/steam/content.ts` 检查独立作品目录，只接受 model.param 配 model.bin，或一个 .napp 及可选同名 .models 目录。拒绝额外文件、链接和 ID 不一致的包。未来以平台返回的数字 ID 注册，校验并经用户确认后才可导入 Studio 目录。Steam 缓存归客户端管理。
- create 分配作品编号，宿主应先保存该编号再 submit，失败重试复用原编号。submit 接受宿主准备好的独立内容目录，核对作者与 AppID，默认仅自己可见并回报进度。首次提交和更新都要处理 needsToAcceptAgreement。未来 UI 应在提交前展示创意工坊协议链接并请求用户确认，成功后打开返回的作品页面。仅主进程可调用接口。任何 Mod 均不持有平台权限。
- 参考 [Steam Workshop 接入指南](https://partner.steamgames.com/doc/features/workshop/implementation) 和 [ISteamUGC](https://partner.steamgames.com/doc/api/ISteamUGC)。

## SDK 1

编辑器中的 SDK 按钮可查看全局类型。每份应用为单个 TypeScript 模块，默认导出异步函数，按顺序 await 调用。不能导入 Node 包或访问宿主对象。清单示例中的 models 使用模型库显示的 ID，也可以留空让用户选择。

```json
{
  "id": "local.inspect",
  "name": "张量检查",
  "author": "Local",
  "version": "1.0.0",
  "sdkVersion": 1,
  "mode": "workspace",
  "permissions": ["inference", "image"],
  "models": [],
  "fields": [
    {"key":"width","label":"输入宽度","type":"number","value":224},
    {"key":"height","label":"输入高度","type":"number","value":224}
  ]
}
```

```ts
export default async function run(ctx: StudioInput, studio: Studio): Promise<StudioResult> {
  if (!ctx.image) return { text: '请选择图片' }
  await studio.progress('正在推理')
  const [out] = await studio.infer({
    inputs: { '': { image: true, width: Number(ctx.fields.width), height: Number(ctx.fields.height) } }
  })
  const sample = await studio.read(out.handle, 0, 16)
  return { text: JSON.stringify({ name: out.name, shape: out.shape, sample }) }
}
```

- mode 支持 chat、window 和 workspace。fields 由宿主渲染为 text、number、slider、select 或 checkbox。使用 ctx.fields 读取值。
- inference 允许使用当前模型或清单列出的依赖。inputs 键为 NCNN 节点名。传空字符串使用对应顺序的默认输入。outputs 省略时读取第一个输出。原始输入为 shape、data，图片使用 image、width、height、color、mean、scale，并按 (像素值 − mean) × scale 处理。支持多输入、多输出、多个模型依次调用。通过 handle 传递上一步输出。
- image 允许使用用户提交的图片或当前视频帧。audio 允许读取 16 kHz 单声道 PCM，最长 5 分钟。使用 ctx.audio.handle 配合 studio.read，或直接把 handle 传给下一次推理。音频原文件和视频原文件不放入会话。
- storage 允许 studio.get 和 studio.set 存取该应用的独立字符串。历史最多提供当前会话内最近 12 次成功请求的文本摘要。结果可返回 text、image 句柄、scale 和像素坐标 boxes。小张量直接附带 data，大张量用 studio.read 分段读取。句柄只在本次任务内有效。
- 单次输入和回读分别限制在 128 MiB。每个任务最多缓存 192 MiB 的输出。应用脚本运行在独立进程的 QuickJS 实例中，堆上限 64 MiB，单段同步计算约 2.5 秒，任务有 5 分钟超时。GPU 按设备序号排队，跨后端序号不代表硬件 UUID。计时包含输出写入，不能用作算子 benchmark。

## 维护目录

从 `ncnn-studio/` 运行开发命令。源码放在 `packages/`，构建和打包工具放在 `tooling/`。根目录保留 pnpm 入口、锁文件、TypeScript 配置和说明。Prettier 读取 `package.json` 中的配置。

| 目录 | 维护内容 |
| --- | --- |
| `packages/desktop/` | Electron 主进程、预加载桥和渲染器，分别在 `main/`、`preload/` 和 `renderer/` |
| `packages/protocol/` | 主进程与界面共享的类型、校验和蓝图规则 |
| `packages/sdk/`、`packages/cli/` | Mod 开发接口和打包命令 |
| `packages/steam/` | Steam 创意工坊接口 |
| `packages/native/` | Rust 运行时与独立的 ncnn 适配器 |
| `packages/mods/mod_<数字 ID>/` | 独立 Mod 的业务代码与工作区源码，不随 Studio 打包 |
| `tooling/` | Electron Vite、安装包配置、图标、原生构建和项目导出脚本 |
| `tooling/tests/` | 本地回归用例，Git 忽略 |
| `.local/` | 本机工具链、构建目录 `build/`、前端输出 `out/`、运行时 `bundle/`、日志 `logs/` |
| `library/` | 开发版数据。工坊内的已安装项目与权重仍按 `mod_<ID>` 和 `model_<ID>` 配对 |
| `release/` | 按版本存放的安装包和免安装程序，运行后可能包含独立的用户数据 |

Git 保留源码、Mod 清单、构建配置、`pnpm-lock.yaml` 和 `packages/native/runtime/Cargo.lock`。本地数据、模型、密钥、测试、依赖和构建产物由项目的 `.gitignore` 排除。关闭开发版后可清理 `.local/build/` 和 `.local/out/`。请保留 `library/`、已有发布目录及离线工具链。

## 源码构建

在 ncnn-studio 仓库根目录运行。先将 GIBEREZ/ncnn-cuda 克隆到同级目录，或用环境变量 NCNN_SOURCE_DIR 指定可信的 ncnn 源码目录。需要 Node.js 24、pnpm 11、Windows MSVC x64 Rust 工具链、CMake 和 Visual Studio。首次安装依赖和打包工具需要联网或对应离线缓存。生产程序无服务器依赖。

```powershell
pnpm install --frozen-lockfile
pnpm exec install-electron
pnpm native
pnpm dev
pnpm check
pnpm dist
```

- pnpm dist 打包时从仓库的 `assets/ncnn.svg` 生成应用和安装包图标、安装向导页眉，以及安装和卸载向导侧图。
- pnpm native 生成猫咪图标，构建 Rust 运行时和独立 CPU SDK，编译 ABI 1 DLL，收集许可证。构建产物仅位于项目内部，不改变根目录 CMake 入口。
- 可选命令 `pnpm h3` 将相邻 `ncnn_vulkan_h3` 的源码、许可证和已构建的 `build/h3-ncnn-vulkan.exe` 连同业务代码、界面导出到 `library/workshop/content/mod_17757120441093120676`。只对项目副本启用 UTF-8 命令行。已有项目不会被覆盖。上游仓库保持原样。独立项目、权重和 LoRA 均不参与 Studio 打包。
- pnpm studio init .local/my-app 创建草稿。pnpm studio check .local/my-app 做类型检查。pnpm studio pack .local/my-app 生成应用包。pnpm studio inspect 文件.napp 查看内容摘要。
- `packages/native/runtime/` 通过标准输入输出接收 JSON-RPC 2.0，读取文件映射的输入张量，写出任务专属结果缓冲。`packages/native/adapter/adapter.h` 定义版本化 C ABI。模型引擎可以独立更新。
- 本地测试目录存在时可运行 `pnpm test`。端到端测试从项目根目录执行，例如 `node tooling/tests/finish.mjs "release/0.1.0/win-unpacked/NCNN Studio.exe"`，需要本机已载入示例项目和权重。
- 应用包内的 SHA-256 校验不能认证发布者。原生适配器、SDK 内的 CMake 及模型解析器具有本机权限。只使用可信资源。工坊仅支持本地导入和发布。Studio 不提供远端账号、遥测或云同步。安装包未经代码签名。

## 署名

Studio 原创代码版权归 GIBEREZ，采用 BSD-3-Clause。上游 ncnn 及猫咪图标来自 Tencent/ncnn，保留其原有许可和署名。安装包的 resources/engine 包含 NCNN-LICENSE.txt 与 THIRD-PARTY-NOTICES.txt。
