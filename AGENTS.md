# AGENTS.md — `dsh-cad-drawing`

本文件保持极薄，仅定义产品真实定位、工程铁律与核心文档索引，详细设计与调研均沉入 `docs/` 与 `dev-data/`。

## 产品定位与方向

- **定位**：MIT 开源的 DeepSeek Harness（`dsh`）AI CAD 工程图纸插件（包名 `dsh-cad-drawing`，界面标题 `"CAD 图纸"` / `"CAD Drawings"`，底层由本地 Rust 原生引擎 `miaotu-cli` 驱动）。
- **核心方向**：打造**对人极速顺手的高性能 WebGL2 矢量看图交互画布 + 人机双向实时状态桥 + 对 Agent 完整确定性的六大工程能力（识图、审图、专业算量、标注、改图、绘图）**。
- **口径红线**：严禁将产品定位或宣传口径自我设限为“只读看图器 / 不支持改图绘图”，也严禁在联网宿主语境下使用“离线 / 100% 离线”作为宣传口径。

## 第一性原理协作准则

1. **宿主真值优先**：绝不臆测 DSH 运行机制。涉及 `systemPrompt`、`output.render()`、PTC `scoped-repl`、右侧栏生命周期、附件块或远程桥接时，必须核对本机实装 `@deepseek-ai/dsh` 源码与真实运行时行为。
2. **面向 AGI / ASI Agent 赋能与人机同屏设计**：
   - 假定接入的 DSH Agent 具备 AGI / ASI 级规划与编码能力，坚持**「赋能而非设卡」**：不设教条前置调用锁或人为阻碍，采用渐进式披露按需调用；原地改图与持久化状态统一通过工作区 `.dsh-cad/backups/` 首触只读原图备份 + `.dsh-cad/INDEX.md` 自解释索引与原子写盘兜底（工作区外散落图纸自动收进 `<dshHome>/workspaces/`）。
   - 统一暴露直觉化通用领域命名（`cad_*` 工具、`cad-drawing` Skill），`miaotu` 仅保留用于内部 RPC 通道、`miaotu-cli` 二进制与 `miaotu://open` 桌面深链。
   - **人机双套话语体系物理隔离（实测铁律）**：凡注入给 Agent 的上下文（`cad_*` 工具名与 Schema 描述、`docs/SKILL.md`、`systemPrompt` 动态块、`output.render()` 返回文本、`.dsh-cad/INDEX.md` 及错误码信息）**必须 100% 采用直白、零隐喻的标准 CAD 与工程业务术语**，确保模型收到图纸任务时零歧义激活工具路由，**严禁渗入任何品牌名或 UI 情绪化意象词（如 `秒图 / miaotu`、`Echo / 鲸呐 / 回声 / 声呐 / 航标`）**；面向人类的情绪化美学符号与状态动词词典（`Project ECHO`）**严格封闭在客户端 UI 表现层（`src/client/` 与 `locale/*.json` 界面文案）**，且对外插件入口标题保持直白通用的 `"CAD 图纸"` / `"CAD Drawings"`。
   - 维护会话隔离的人 ↔ Agent 右侧栏双向状态同步与反 `cua` 截屏负向路由；相对路径一律按会话 `workingDirectory` 解析（严禁回退 `process.cwd()`）；`output.render()` 必须输出有界结构化工程明细与完整路径。
3. **人类 UI 奥卡姆剃刀与克制美学**：高频画布动作与核心事实前置，技术诊断收纳至信息浮层或高级折叠区；遵循宿主 `--dsw-alias-*` 明暗语义 Token，模态深度 `<= 1`；在极简冷峻骨架之上以克制的声呐微动效与视觉细节画龙点睛。

## 机械工程护栏（零妥协）

1. **单一总检入口**：`bun run check`（串联 `dprint check`、`bun run structure`、`bun run typecheck`、`bun run lint`、`bun run test`、`bun run knip`）。
2. **零注释 · 行数上限 · 零逃生口**：`.ts/.tsx/.js/.mjs/.cjs/.css` 源码零注释；单文件 `<= 500` 行按职责纵向高内聚拆分；严禁 `any`、`as unknown as`、`@ts-ignore`、`.skip/.only` 及跨层违规导入（`shared` / `typert` / `host` / `client`）。
3. **DSH 抗升级硬边界**：
   - `package.json` 严禁任何 `@deepseek-ai/*` 进入 `dependencies` 或 `peerDependencies`，宿主服务一律动态探测并优雅降级。
   - 工具 JSON Schema 严格锁定 `dsh-tools` 官方白名单关键字，细粒度校验放 `execute()` 内由 Zod 执行。
   - 前端 `dist/client.js` 封装 `window.__ModuleLoader__.load({ id: "dsh-cad-drawing", ... })`，外部 `require` 仅允许 `react` 与 `@deepseek-ai/dsh-client-ui-primitives/client`。
   - 控制面 RPC 保持轻量 JSON，重二进制瓦片与文件流走认证 Fetch 路由；五平台预编译 `miaotu-cli`（Linux `glibc <= 2.28`、`darwin-x64` ad-hoc 签名）强制 SHA-256 校验且零私有路径泄漏。
4. **实证交付**：合并或发版前必须跑通 `bun run format`、`bun run check`、`bun run build`、`bun run check:pack`、`bun run proof:ui` 及 `scripts/verify-dsh-live.mjs` 真宿主实装验证；主推 npm 包名安装以启用 DSH 原生自动更新。

## 核心文档索引

- **现行实现与发布文档**：
  - [项目说明（README.md）](README.md) · [中文插件详情页](docs/DETAIL.zh.md) · [英文插件详情页](docs/DETAIL.md)
  - [现行架构说明](docs/architecture.md) · [UI 设计简报](docs/design-brief.md) · [内置 Skill SOP](docs/SKILL.md)
- **下一代架构、竞品与全能力规划（`dev-data/`）**：
  - [架构设计总览与四大公理](dev-data/01架构/README.md) · [v1 现状与代码审计](dev-data/01架构/01-v1现状基线与代码审计.md) · [v2 总体架构设计](dev-data/01架构/02-v2总体架构设计.md) · [.dsh-cad 与 INDEX 协议](dev-data/01架构/03-工作区存储与INDEX协议.md) · [内核与双表面接口契约](dev-data/01架构/04-内核通信与双表面接口契约.md)
  - [竞品分析：优秀的 AI-CAD 产品](dev-data/00竞品分析/优秀的AI-CAD产品.md) · [竞品分析：优秀 DSH 插件与防崩实践](dev-data/00竞品分析/优秀DSH插件.md)
  - [算量能力规划（15 模块 / 365 项）](dev-data/02功能规划/03给Agent的能力/03算量能力分析/算量能力规划.md) · [宣传口径草稿](dev-data/04宣传口径/草稿.md)
  - [美学与 UI/UX 体验设计（Project ECHO）](dev-data/05美学与体验设计/README.md) · [设计系统宪法与组件树选型](dev-data/05美学与体验设计/00-设计系统宪法与组件树选型.md) · [v2 体验缺口审计](dev-data/05美学与体验设计/01-v2现状基线与体验缺口审计.md) · [宿主真值与鲸呐美学系统](dev-data/05美学与体验设计/02-宿主真值与鲸呐回声美学系统.md) · [全表面交互规格](dev-data/05美学与体验设计/03-全表面交互与视觉详细设计.md) · [原型与开发路线图](dev-data/05美学与体验设计/04-分阶段开发与原型验证路线图.md)
