# CAD 图纸 / CAD Drawings (`dsh-cad-drawing`)

免 AutoCAD、免 ODA、免 Python 的 [DeepSeek Harness (`dsh`)](https://github.com/deepseek-ai/deepseek-harness) AI CAD 工程图纸插件。在 DSH 右侧栏提供高性能 WebGL2 矢量看图交互画布与人机双向实时状态桥，同时为智能体暴露 6 个纵向高内聚的 `cad_*` 确定性工程工具、`cad-drawing` Skill 与工作区 `.dsh-cad/INDEX.md` 持久化账本（全面兼容 DSH 原生、PTC `scoped-repl` 与 ACP 外部 Agent 模式）；底层由本地 Rust 引擎 `miaotu-cli` 驱动，MIT 开源。

![CAD 图纸插件功能预览](docs/preview.zh.svg)

## 安装

### 推荐：通过 npm 包名安装（支持 DSH 插件页自动检查更新与一键升级）

- **DeepSeek Harness 桌面端 / Web 端**：打开 **插件 → 添加插件**，输入 `dsh-cad-drawing` 安装即可（国内网络自动回退 `npmmirror`）。
- **CLI 安装**：

```bash
dsh plugin --profile web add dsh-cad-drawing
```

> 若此前安装过旧包名 `dsh-miaotu` 或 `v1.x` 版本，直接升级或重装 `dsh-cad-drawing` 即可（本地 SHX/TTF 字库目录与主题设置通过 `schemaVersion: 2` 迁移器自动无损继承，历史会话中的 `v1.x` 结果卡亦保持完整渲染兼容）。

### 内网 / 手动安装包（GitHub Releases）

```bash
dsh plugin --profile web add https://github.com/LuarAssassin/dsh-cad-drawing/releases/download/v2.1.0/dsh-cad-drawing-2.1.0.tgz
```

首次打开图纸或调用工具时，插件按国内主镜像（`https://miaotu.x3yun.com/releases/cli/v1.0.5/`）与 GitHub Release 备援自动拉取对应平台的 `miaotu-cli` 二进制并执行 **SHA-256 校验**，支持 **macOS (`darwin-arm64` / `darwin-x64`)**、**Windows (`win32-x64`)** 与 **Linux (`linux-x64` / `linux-arm64`, `glibc >= 2.28`)**；亦可在设置页指定自定义 `miaotu-cli` 路径或环境变量 `MIAOTU_CLI_BIN`。

## 在 DSH 右侧栏人机同屏协同

点击文件树中的本机 `.dwg`、`.dxf`、`.ncad` 或微信 `.dwg..octet-stream` 图纸，或由 Agent 调用 `cad_viewer`（含 PTC `run_code` 模式），即可在右侧栏统一以 `dsh-resource://file/...` 资源标签打开交互画布：

- **WebGL2 矢量流直出与后台显存休眠**：就绪环境下直接通过 `/api/miaotu/vector` 拉取 LOD0 二进制矢量瓦片首帧上屏（最高 `10,000×` 缩放，缩放、平移、暗蓝图/素纸面主题切换与图层显/灰/隐零宿主重绘）；标签页 `keepMounted` 常驻并在后台隐藏超 90 秒后自动释放非驻留细节 VBO。无 WebGL2 环境或双图差异图自动回退内存光栅视口细化。
- **双向状态感知与图元框选**：当前打开图纸路径、布局、图框、可见世界坐标 `visibleBbox`、`Shift+点击/框选` 选中的图元句柄 `selectedHandles[]`、红线批注与测量读数实时按会话隔离注入系统上下文，Agent 无需用户重复报路径即可直接接力查询或复核。
- **`.dsh-cad/` 工作区持久化与自解释索引**：纯读看图与查询保持零文件污染；人工或 Agent 新增的测量记录、红线批注、审图问题单与交付文件自动落盘工作区 `.dsh-cad/`（工作区外图纸自动归档至 `<dshHome>/workspaces/<hash>/.dsh-cad/`），并原子维护 `.dsh-cad/INDEX.md` 供人机跨轮次随时查阅。

## 6 个纵向高内聚 `cad_*` 确定性工具

| 工具           | 职责                                                                                                                                                                                                     | 关键产出                                                         |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `cad_viewer`   | 读取或驱动右侧栏 WebGL2 看图画布（打开/跳图框/聚焦 bbox 或句柄、命名高亮组 `highlights`、红线投射、可选唤起桌面端 `openDesktop`）                                                                        | 当前会话画布状态、选中句柄与实时联动                             |
| `cad_inspect`  | 格式魔数嗅探（兼容微信异常后缀）、版本/单位/布局/包络体检与工作区 `.dsh-cad` 状态摘要                                                                                                                    | 体检明细 + 缺失 Xref / 缺字体 / 截断预警                         |
| `cad_query`    | 基于常驻热内存的统一确定性查询：`select = 'sheets' \| 'layers' \| 'blocks' \| 'texts' \| 'entities'`                                                                                                     | 图框目录、图层长度/面积、块属性、文字坐标与精确几何尺寸          |
| `cad_audit`    | 双图几何与图框对齐比对（未传 `baseFile` 时自动匹配 `.dsh-cad/backups/` 首触只读原图备份）及审图问题账本维护                                                                                              | 新增/删除线段、变更热点、红蓝叠加图与 `.dsh-cad/ledgers/` 问题单 |
| `cad_annotate` | 在 `.dsh-cad/ledgers/` 中持久化增删改查世界坐标红线批注（`cloud` / `arrow` / `text`）并实时同步右侧栏画布                                                                                                | 结构化批注账本与 `.dsh-cad/INDEX.md` 更新                        |
| `cad_export`   | 工程交付统一出口：`kind = 'render'`（局部高清 PNG + 当轮多模态图像块直出）、`'pdf'`（0 位图真矢量 PDF）、`'table'`（纯 Node 双表 `.xlsx` / `.csv`）、`'batch'`（目录级并发批处理与 `ctx.jobs` 后台任务） | 本地交付文件完整路径、浏览器认证下载与多模态复核附件             |

## 开发与实证门禁

```bash
bun install --frozen-lockfile
bun run check       # 格式 + 结构护栏（零注释 / <=500 行 / 子层 DAG / 系统能力白名单）+ 类型 + Lint + 单测 + Knip
bun run build       # 构建 dist/index.js, dist/remote.js, dist/typert.host.js, dist/client.js
bun run check:pack  # npm pack 解包核验入口、白名单、10 个 Typert 方法与双语预览 SVG
bun run proof:ui    # Playwright 无头浏览器亮/暗/窄栏与交互实证
```

文档：[架构说明](docs/architecture.md) · [UI 设计简报](docs/design-brief.md) · [内置 Skill SOP](docs/SKILL.md) · [开发守则](AGENTS.md)

---

## English

**`dsh-cad-drawing` (CAD Drawings)** is an MIT-licensed AI CAD plugin for [DeepSeek Harness (`dsh`)](https://github.com/deepseek-ai/deepseek-harness) powered locally by the Rust engine `miaotu-cli`. It combines a 60 fps WebGL2 vector sidebar canvas, a session-isolated human-agent bidirectional state bridge, `.dsh-cad/INDEX.md` workspace persistence, and 6 cohesive deterministic `cad_*` tools (`cad_viewer`, `cad_inspect`, `cad_query`, `cad_audit`, `cad_annotate`, `cad_export`).

- **Install**: `dsh plugin --profile web add dsh-cad-drawing` (zero `@deepseek-ai/*` runtime or peer dependencies; prebuilt SHA-256 verified `miaotu-cli` binaries for macOS, Windows, and Linux).
- **License**: [MIT](LICENSE)
