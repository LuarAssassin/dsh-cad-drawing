# CAD 图纸 / CAD Drawings (`dsh-cad-drawing`)

免 AutoCAD、免 ODA、免 Python 的 [DeepSeek Harness (`dsh`)](https://github.com/deepseek-ai/deepseek-harness) CAD 工程图纸插件。在 DSH 右侧栏直接看图、算量、批注与导出矢量 PDF/Excel，同时让 AI **实时感知右侧栏打开的图纸**，并提供 13 个 `cad_*` 确定性读图原语与 `cad-drawing` Skill（全面兼容 DSH 原生、PTC 与 ACP 外部 Agent 模式）；底层由本地 Rust 引擎 `miaotu-cli` 驱动，**图纸本机解析、不上传原图**，MIT 开源。

![CAD 图纸插件功能预览](docs/preview.zh.svg)

## 安装

### 推荐：通过 npm 包名安装（支持 DSH 插件页自动检查更新与一键升级）

- **DeepSeek Harness 桌面端 / Web 端**：打开 **插件 → 添加插件**，输入 `dsh-cad-drawing` 安装即可（国内网络自动回退 `npmmirror`）。之后每次发版，DSH 插件页会自动检测新版本并提供一键升级与失败回滚。
- **CLI 安装**：

```bash
dsh plugin --profile web add dsh-cad-drawing
```

> 若此前安装过旧包名 `dsh-miaotu` 或 `.tgz` 离线包，卸载旧包后改用 `dsh-cad-drawing` 包名重装即可（已配置的本地 SHX/TTF 字库目录与主题设置会自动无损继承）。

### 一句话交给 DeepSeek Harness / 大模型自动安装

> 请读 `https://miaotu.x3yun.com/DSH.md`，自动检测 DeepSeek Harness，校验 SHA-256 后安装最新 CAD 图纸插件（`dsh-cad-drawing`）。

完整安装说明与自动追踪清单托管在 `https://miaotu.x3yun.com/DSH.md` 与 `https://miaotu.x3yun.com/releases/dsh-latest.json`（国内主线直下 + GitHub Release 备援）。

### 内网 / 手动安装包（GitHub Releases）

内网或手动安装环境可在 [Releases](https://github.com/LuarAssassin/dsh-cad-drawing/releases) 下载对应版本 `dsh-cad-drawing-<version>.tgz`，在桌面端 **插件 → 添加插件** 选择压缩包，或执行：

```bash
dsh plugin --profile web add https://github.com/LuarAssassin/dsh-cad-drawing/releases/download/v1.1.3/dsh-cad-drawing-1.1.3.tgz
```

安装完成后自动注册 **13 个 `cad_*` 确定性工具（兼容原生 / PTC / ACP 全模式，相对路径自动按当前会话工作目录解析）**、内置 **`cad-drawing` Skill**、系统提示词路由与会话级右侧栏图纸实时状态感知（`plugin:cad-drawing` + `cad:active-drawing`）、右侧栏看图器及原生设置页。首次打开图纸或调用工具时，插件会按国内主镜像（`https://miaotu.x3yun.com/releases/cli/v1.0.5/`）与 GitHub Release 备援自动拉取对应平台的 `miaotu-cli` 二进制并执行 **SHA-256 校验**；缓存就绪后所有读图、比对、算量与出图全部在本机执行，不上传原图。

- 当前预编译二进制覆盖：**macOS Apple Silicon (`darwin-arm64`)**、**macOS Intel (`darwin-x64`)**、**Windows x64 (`win32-x64`)**、**Linux x64 (`linux-x64`)**、**Linux ARM64 (`linux-arm64`)**（Linux 要求 `glibc >= 2.28`）。
- 其他架构或内网环境：在插件设置页 **解析引擎 → 高级** 中填写自定义 `miaotu-cli` 路径，或设置环境变量 `MIAOTU_CLI_BIN`。

默认下载的 `1.0.5` 本地引擎内置常驻 `serve` 会话、二进制矢量瓦片流（支持侧栏 WebGL2 60 fps 零缓冲看图）与 BVH 对象捕捉；若自定义指向旧版 `1.0.1` 引擎，自动无缝回退至单次渲染与自由取点模式。

## 在 DSH 右侧栏直接看图

点击 DSH 文件树里的本机 `.dwg` 或 `.dxf`，即可在右侧栏打开交互式看图器。也可以从右侧栏新标签页选择 **CAD 看图**，粘贴本机图纸路径。支持 `.ncad` 和微信的 `.dwg..octet-stream` 后缀，不接管远程主机文件。右侧栏按会话隔离：当前打开的图纸路径、布局、图框、隐藏图层、可见视口坐标，以及用户在画布上框选的**红线批注坐标/文字**与**测量读数明细**均会实时同步到当前会话上下文；同时 Agent 调用 `cad_viewer` 打开或聚焦图框/句柄时也会自动驱动当前会话右侧栏跳转，实现真正的人机双向协同。

- 滚轮以光标为中心缩放，按住左键拖动平移，双击适应窗口。
- 配合支持矢量瓦片的 `miaotu-cli`，看图器在浏览器内用 WebGL2 直接绘制矢量线段，先显示粗略层级、再按需加载细节，缩放、平移、切换主题和图层都不再请求宿主渲染。旧版 CLI、不支持 WebGL2 的环境与差异图自动使用 PNG 看图器。
- 切换 **暗蓝图 / 素纸面**，按编号或图名选择图框。用 **找字** 输入房间名或设备编号，在结果列表点选或按上一处、下一处，视图会切换到对应图框并高亮文字。
- **图层** 按实体数排列全部图层。筛选后将原图中可见的图层设为显、灰或隐，再点 **应用**。选择 **恢复全部** 可撤销所有图层覆盖。
- 放大或拖动后，当前视区会自动细化。切换主题或图层时保留位置和缩放比例，双击或点击 **适应** 即可返回当前图框或整图。
- **测量** 支持距离、连续长度和面积。依次点击图面，双击或点 **完成** 结束连续线或多边形。捕捉符号分别表示端点、中点、交点和最近点。填写分类后点 **记入清单**，可按分类汇总并导出 Excel 或 CSV。读数使用图纸单位，面积使用平方单位。
- **批注** 中拖动可画云线或箭头，输入文字后点击图面放置。使用工具时仍可滚轮缩放、中键或按住 Shift / Alt 拖动平移，按 Esc 退出。清单和批注保留在当前看图会话中，切换文件或关闭标签前请先导出。
- **导出 PDF** 支持当前视图、按图框分页和整图，可选纸面反色、纯黑白或原色。图层设置和批注随图输出，全部使用矢量路径。PDF、XLSX 和 CSV 保存到 `<dshHome>/exports/miaotu/`，不会改写原图。可复制保存路径，12 MiB 以内的文件还会触发浏览器下载。
- 聊天结果卡片可直接预览渲染图、缩放比对图并查看变更热点，或核对 PDF 页数、位图数和体积。

## 装完就能直接发给 Agent 的三句话

- **建筑 / 总图**：「检查 `drawings/` 里 20 张施工图，先报缺失外参和单位，再提取所有图框图签生成图纸目录 Excel，并核对防火门块数量与门窗表有没有出入。」
- **机械 / 制造**：「比对 `part-v1.dwg` 和 `part-v2.dwg` 的几何变更，把偏移位置标出红蓝差异图给我看，再隐藏辅助层导出黑白矢量 PDF 工艺卡。」
- **现场 / 监理**：「打开微信下载的 `plan.dwg..octet-stream`，找出所有 `FM甲` 编号与精确坐标，把问题位置圈上红色云线导出矢量 PDF，再在秒图桌面端帮我定位到最关键那处。」

## 五大行业真实任务与原子组合

| 行业 / 角色                | 高频工程任务                                                              | 插件落地的确定性闭环                                                                       | 原子组合                                                               |
| -------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| **建筑 / 装饰 / 总图**     | 多图整理图纸目录；门窗数量与门窗表核对；提取疏散净宽                      | 批量拆图框提 `ATTRIB` 图签出 Excel；按块与全文检索交叉核对，疑点局部渲染复核               | `inspect` + `sheets` + `blocks` + `search` + `render` + `export_table` |
| **结构 / 施工现场**        | 查 `%%130–135` 钢筋符号；比对初设与施工图柱网移位；现场要带红云线大样 PDF | 加载本地 SHX/TTF 字库精准检索；`f64` Diff 抓位移出红蓝图，带红云线导出矢量 PDF             | `inspect` + `search` + `diff` + `render` + `export_pdf`                |
| **机电 MEP / 造价**        | 统计给水/消防/桥架各图层管线总长与设备表；防缺 Xref 少算                  | `inspect` 先置拦截缺失外参和单位；`layers` + `blocks` + `query` 汇总管线总长导出双表 Excel | `inspect` + `layers` + `blocks` + `query` + `export_table`             |
| **机械 / 钣金 / 模具**     | 批量提零件包络尺寸、材质与公差；找 0.5 mm 孔位微调；出黑白工艺卡 PDF      | 批量提取外轮廓尺寸与属性成表；零容差 `f64` Diff 揪出微调；隐藏无关层出 0 位图黑白 PDF      | `inspect` + `query` + `blocks` + `diff` + `export_pdf` + `batch`       |
| **甲方 / 监理 / 项目经理** | 直开微信 `.dwg..octet-stream` 新版合图；会前 10 分钟出变更纪要并投屏精看  | 魔数嗅探直开畸形后缀，自动出红蓝差异图与批注 PDF，一键 `miaotu_open` 拉起秒图桌面端高亮    | `inspect` + `diff` + `render` + `export_pdf` + `open`                  |

## 13 个 `cad_*` 确定性工具（完整结构化输出 + 会话工作目录自动解析，禁止看图口算）

所有数量、尺寸、坐标、图层、块属性与双图 Diff 全部由 Rust 引擎确定性输出结构化明细（无论 `standard` 原生工具模式、`ptc` 代码模式还是 `ACP` 外部 Agent 模式均开箱可用），渲染 PNG 仅作视觉局部复核（`read_image`）：

| 工具               | 职责                                                                                     | 关键产出                                                   |
| ------------------ | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `cad_viewer`       | 读取或在 DSH 右侧栏内置看图器中打开/聚焦图纸，按会话实时同步状态                         | 当前打开图纸状态、布局/图框/视口与侧栏预览                 |
| `cad_inspect`      | 格式嗅探（含微信异常后缀）、版本/单位/布局/实体体检与诊断（可省略 `file`）               | 体检明细 + 缺失 Xref / 缺字体 / 截断预警                   |
| `cad_sheets`       | 自动识别多图框目录、标题栏候选图名与边界坐标                                             | 图框明细列表                                               |
| `cad_layers`       | 按图层导出可见性、实体数与精确线段总长 / 闭合面积                                        | 全量图层与管线长度统计                                     |
| `cad_search`       | 全文子串/正则搜索（含中文 SHX 与 GB/T 50105 钢筋符号）                                   | 句柄、图层、世界坐标与分页命中明细                         |
| `cad_blocks`       | 块定义、频次与图签、门窗与设备属性提取                                                   | 块统计与实例属性明细                                       |
| `cad_query`        | 按句柄 / 世界 bbox / 图层 / 实体类型执行精确空间几何查询                                 | 精确长度、闭合面积、包络尺寸与邻近文字                     |
| `cad_diff`         | 双版图纸几何比对、图框对齐、变更热点聚类与红蓝差异图                                     | 新增/删除统计、热点 bbox 与红蓝差异 PNG                    |
| `cad_render`       | 按整图 / 图框 / bbox / 句柄裁剪高清 PNG（`out` 可省自动缓存），支持图层开关灰显          | 本地 PNG 完整路径与视口世界坐标                            |
| `cad_export_pdf`   | 导出真矢量 PDF（整图 / 图框分页 / 视口、纸面 / 黑白 / 原色、支持红云线批注）             | 本地矢量 PDF（`raster_images: 0`）                         |
| `cad_export_table` | 导出明细 + 分类汇总双表 `.xlsx` 或 `.csv`                                                | 本地表格完整路径与分类汇总统计                             |
| `cad_batch`        | 多图目录并发只读批处理（`inspect/search/sheets/export-pdf`），支持 `ctx.jobs` 后台与取消 | 后台 Job ID 或逐文件隔离汇总结果                           |
| `cad_open_desktop` | 经 `miaotu://open?...` 唤起外部桌面看图器居中高亮目标句柄/图框                           | 拉起状态（未装返回 `https://miaotu.x3yun.com/INSTALL.md`） |

## 实测基线与坦诚边界

2026-12-28 实测（所有数据均在本地真实工程 DWG 语料上跑出，不附第三方原图）：

- **插件安装体积与速度**：`dsh-cad-drawing-1.1.3.tgz`（**零 `@deepseek-ai/*` 运行时/peer 依赖**），在 `@deepseek-ai/dsh@0.4.0-rc.1` 隔离 profile 中实测无冲突装入，宿主启动后 `dsh-cad-drawing` 进入 **`active`** 状态，自动注册全部 13 个 `cad_*` 工具、`cad-drawing` Skill、`systemPrompt` 路由与状态上下文及 Typert Host RPC。
- **真实图纸性能**：Apple M4 上 `78,528` 实体 / `1,129,869` 线段电气图 `inspect` **226.6 ms**（自动报出 3 个缺失 Xref、提取 303 处块参照与图签属性）；10 张机械图 `batch inspect` **176.6 ms**；机械双图 `diff` + 红蓝渲染 **174.5 ms**；Windows x64 `inspect` **135.4 ms**；导出 PDF 实测 `0` 个整页光栅位图。
- **人机边界与限制**：
  - **原图只读**：不提供 DWG 二进制回写（避免破坏甲方原图与天正对象），交付走真矢量 PDF 与 Excel。
  - **天正与外参**：依赖可用代理图形（ProxyGraphics）；无代理图形的天正自定义实体可能不完整显示；缺失 Xref 会在工具摘要与结果卡顶部显式预警。
  - **桌面深链联动**：`cad_open_desktop` 需本机已装外部桌面看图器（见 `https://miaotu.x3yun.com`），未安装不影响右侧栏看图器与其他 12 个工具正常使用。

## 为什么升级不易崩

- **零 `@deepseek-ai/*` 运行时与 `peerDependencies`**：宿主服务均经 `readCtxService()` 动态探测并优雅降级，`engines.dsh` 设下限 `>=0.3.0-rc.1`。
- **机械拦截 Schema 与前端白名单**：所有工具参数锁定 `dsh-tools` 官方白名单关键字 + 执行期 Zod 校验；前端 `dist/client.js` 仅允许外部 `require("react")` 与 `require("@deepseek-ai/dsh-client-ui-primitives/client")`。
- **双版本自动化回归 CI**：每次提交自动解包校验 `.tgz` 并在 npm 最新两版 `@deepseek-ai/dsh` 上实装验证。

## 开发与校验

```bash
bun install --frozen-lockfile
bun run check       # 格式 + 结构护栏（零注释 / <=400 行）+ 类型 + Lint + 单测 + Knip
bun run build       # 构建 dist/index.js, dist/remote.js, dist/typert.host.js, dist/client.js
bun run check:pack  # npm pack 解包校验全部入口、白名单与 640x360 双语 SVG
```

文档：[架构说明](docs/architecture.md) · [UI 设计简报](docs/design-brief.md) · [内置 Skill SOP](docs/SKILL.md) · [开发守则](AGENTS.md)

---

## English

**`dsh-cad-drawing` (CAD Drawings)** is an MIT-licensed DWG/DXF CAD plugin for [DeepSeek Harness (`dsh`)](https://github.com/deepseek-ai/deepseek-harness) powered locally by the Rust engine `miaotu-cli` — view drawings directly in DSH's right sidebar without AutoCAD, sync your open drawing live to the session context, and give AI 13 deterministic `cad_*` tools while keeping source drawings strictly local.

- **Install (Recommended)**: `dsh plugin --profile web add dsh-cad-drawing` (or enter `dsh-cad-drawing` in DeepSeek Harness **Plugins → Add Plugin** for built-in update checks and one-click upgrades; manual `.tgz` tarballs remain on [GitHub Releases](https://github.com/LuarAssassin/dsh-cad-drawing/releases)).
- **Interactive sidebar viewer** — Click a local `.dwg` or `.dxf` in the DSH file tree, or paste a local path into the Miaotu CAD Viewer tab. Zoom around the pointer, drag to pan, double-click to fit, switch sheets and themes, or filter layers. With a vector-capable CLI the sidebar draws the drawing natively with WebGL2 from uncompressed binary tiles, so zoom, pan, theme and layer changes need no host render; otherwise the viewport sharpens automatically after zooming or panning. Theme and layer changes preserve the camera. Fit restores the base instantly.
- **Find and measure** — Search drawing text and step between highlighted matches across sheets. Show, dim or hide individual layers. Click to measure distance, polyline length or area and save categorized records as XLSX or CSV. The default `1.0.5` resident CLI supports WebGL2 vector tiles plus endpoint, midpoint, intersection and nearest-point snaps (older `1.0.1` binaries gracefully fall back to raster refinement and free placement).
- **Markup and delivery** — Drag clouds and arrows or type a note and click to place it. Shift-drag pans while drawing. Esc exits the tool. Export the current view, sheets or the entire drawing as a vector PDF with the selected layers and marks. The host saves exports under `<dshHome>/exports/miaotu/` and offers a path to copy. Files up to 12 MiB also download in the browser. Export before closing the drawing to keep your work.
- **13 deterministic `cad_*` tools (Native, PTC & ACP ready)**: registers `cad_viewer`, `cad_inspect`, `cad_sheets`, `cad_layers`, `cad_search`, `cad_blocks`, `cad_query`, `cad_diff`, `cad_render`, `cad_export_pdf`, `cad_export_table`, `cad_batch`, and `cad_open_desktop` upfront (~14 KB total schema) with automatic session `workingDirectory` relative-path resolution.
- **Prebuilt binaries**: macOS Apple Silicon (`darwin-arm64`), macOS Intel (`darwin-x64`), Windows x64 (`win32-x64`), Linux x64 (`linux-x64`), and Linux ARM64 (`linux-arm64`, `glibc >= 2.28`), SHA-256 verified on bootstrap; zero `@deepseek-ai/*` runtime or peer dependencies.

## License

[MIT](LICENSE)
