# 秒图 Miaotu CAD (`dsh-miaotu`)

> **100% 离线零上传 · 免 AutoCAD / 免 ODA / 免 Python · MIT 开源的 DeepSeek Harness (`dsh`) 工程图纸插件**\
> **Offline, Zero-Upload DWG/DXF Engineering Plugin for DeepSeek Harness (`dsh`)**

![秒图 CAD 插件功能预览](docs/preview.zh.svg)

---

## 一句话安装 / One-Line Install

```bash
dsh plugin --profile web add dsh-miaotu
```

装完即自动注册 **12 个离线 CAD 工具** + 内置 **`miaotu-cad` 工程 Skill** + 原生 DSH 设置页与右侧栏交付预览，**零 `@deepseek-ai/*` 运行时依赖冲突**，引擎 `miaotu-cli` 首次使用时按国内优先（`https://miaotu.x3yun.com/releases/cli/`）+ GitHub Release 备援自动拉取并执行 **fail-closed SHA-256 强校验**；缓存就绪后全部读图、比对、算量与出图 **100% 本地离线，图纸 0 字节离开本机**。

---

## 五大行业工程师真实任务地图 / Five-Industry Task Map

| 行业 / 角色                | 工程师日常痛点                                                                                   | 接入 `dsh-miaotu` 后的离线闭环                                                                                            | 原子组合                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| **建筑 / 装饰 / 总图**     | 50 张施工图整理图纸目录；核对门窗编号与门窗表一致性；提取无障碍/疏散净宽                         | 离线批量拆图框提取图签属性一键成 Excel；确定性统计门窗块与编号并交叉核对，局部高清渲染复核疑点                            | `inspect` + `sheets` + `blocks` + `search` + `render` + `export_table` |
| **结构 / 施工现场**        | 核查梁板配筋图 `%%130–135` 钢筋符号；比对初设与施工图柱网/剪力墙移位；现场要带红云线局部大样 PDF | 加载本地 SHX/TTF 字库精准解码钢筋符号；`f64` Diff 毫秒级抓出每处位移并出红蓝图，带红云线导出真矢量 PDF                    | `inspect` + `search` + `diff` + `render` + `export_pdf`                |
| **机电 MEP / 造价算量**    | 统计各层给水/消防/桥架图层管线总长与配电箱/阀门清单；防止缺失 Xref 导致少算                      | `inspect` 先置拦截缺失 Xref 与单位陷阱；`layers` + `blocks` + `query` 确定性汇总管线长度与点位，输出明细+汇总双表 Excel   | `inspect` + `layers` + `blocks` + `query` + `export_table`             |
| **机械制造 / 钣金 / 模具** | 30 张客户零件图提包络尺寸、公差与材质；找出 V2 改图 0.5mm 孔位微调；出黑白车间工艺卡 PDF         | 批量提取外形尺寸与属性成表；零容差 `f64` Diff 精准定位任意孔位/倒角微调；隐藏无关层导出 0 位图黑白矢量 PDF                | `inspect` + `query` + `blocks` + `diff` + `export_pdf` + `batch`       |
| **甲方 / 监理 / 项目经理** | 微信刚收到 `.dwg..octet-stream` 新版合图，10 分钟后开会要变更清单与标红图并投屏精看              | 魔数嗅探直开微信畸形后缀，自动比对上周版本产出变更纪要 + 红蓝差异图 + 批注 PDF，一键 `miaotu_open` 拉起秒图桌面端高亮投屏 | `inspect` + `diff` + `render` + `export_pdf` + `open`                  |

---

## 9 大离线原子能力 + 4 大组合编排（12 个 DSH 工具）

所有数量、尺寸、坐标、图层、块属性与双图 Diff 全部由无头 Rust 引擎 `miaotu-cli` 确定性输出规范 JSON（原生支持 `dsh` PTC 编程模式），绝不靠视觉模型“看整图口算工程量”：

| 工具名                | 职责                                                                                         | 确定性产出                                                     |
| --------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `miaotu_inspect`      | 魔数嗅探（含微信 `.dwg..octet-stream`）、版本/单位/布局/实体体检与风险诊断                   | 体检 JSON + 缺失 Xref / 缺字体 / 截断预警                      |
| `miaotu_sheets`       | 自动拆分多图框并识别标题栏图名、边界与宽高比                                                 | 图框数组 JSON                                                  |
| `miaotu_layers`       | 按图层导出开关、颜色、实体数与精确线段总长 / 闭合面积                                        | 图层算量 JSON                                                  |
| `miaotu_search`       | 全文子串/正则搜索（解码中文 SHX 与 GB/T 50105 `%%130–135` 钢筋符号）                         | 句柄、图层、世界坐标与分页命中 JSON                            |
| `miaotu_blocks`       | 块定义、频次与 `INSERT` / `ATTRIB` 图签/门窗/设备属性提取                                    | 块统计与 BOM 实例明细 JSON                                     |
| `miaotu_query`        | 按句柄 / 世界坐标 bbox / 图层 / 实体类型执行精确 `f64` 空间查询                              | 精确长度、闭合面积、包络与邻近文字 JSON                        |
| `miaotu_diff`         | 双版图纸 `f64` 几何比对、图框对齐、变更热点聚类与红蓝差异图                                  | 新增/删除线段数、热点坐标与差异 PNG                            |
| `miaotu_render`       | 按整图 / 图框 / bbox / 句柄裁剪离屏高清 PNG（配合 `read_image` 局部精看）                    | 本地 PNG 路径、尺寸与世界视口坐标                              |
| `miaotu_export_pdf`   | 导出 100% 真矢量 PDF（整图/图框分页/视口、纸面/黑白/原色、支持红云线批注）                   | 本地矢量 PDF 路径（`raster_images: 0`）                        |
| `miaotu_export_table` | 导出明细+分类汇总双表 `.xlsx` 或防公式注入 UTF-8 BOM `.csv`                                  | 本地表格路径与汇总统计                                         |
| `miaotu_batch`        | 多图目录并发只读批处理（`inspect/search/sheets/export-pdf`），支持 `ctx.jobs` 后台任务与取消 | 后台 Job ID 或前台隔离汇总 JSON                                |
| `miaotu_open`         | 安全校验 `miaotu://open?...` 深链，一键唤起本机秒图桌面端居中高亮目标句柄/图框               | 拉起状态（未安装时返回 `https://miaotu.x3yun.com/INSTALL.md`） |

---

## 人机分工边界与防坑保障 / Human-Agent Boundary & Safeguards

- **交给 Agent（`dsh-miaotu`）**：50+ 张图纸批量扫图建目录、跨图搜编号、亚毫米 `f64` 双图比对、按层管线与块属性算量底稿、带红云线的真矢量审图 PDF 与双表 Excel。
- **留给人类（秒图原生桌面端 + DSH 极简卡片）**：无级 `wgpu` 极速看图缩放、人眼终审与现场投屏；DSH 内仅保留精简结果卡片（单行 KPI + 琥珀防坑预警 + 最多 2 个直达动作）与右侧栏交付预览。
- **三条安全与工程铁律**：
  1. **原图只读、0 字节上传**：绝不修改原始 DWG 二进制，绝不把甲方图纸上传任何云端。
  2. **升级防崩架构**：零 `@deepseek-ai/*` 运行时依赖与 `peerDependencies`；工具 Schema 机械锁定官方白名单关键字；客户端外部依赖仅白名单 `react` 与 `@deepseek-ai/dsh-client-ui-primitives/client`；CI 自动对 npm 最新两版 `@deepseek-ai/dsh` 跑真实安装与 `--dump-config` 兼容回归。
  3. **前置防坑**：一旦 `miaotu_inspect` 检出缺失 Xref、缺 SHX 字体或几何截断，工具摘要与卡片顶部立刻以琥珀提示条预警，帮工程师在算量与出图前避开隐蔽大坑。

---

## 本地开发与校验 / Development & Verification

```bash
bun install
bun run check       # 格式 + 结构护栏 + 类型 + Lint + 单元测试 + Knip 死代码检查
bun run build       # 构建 dist/index.js, dist/remote.js, dist/typert.host.js, dist/client.js
bun run check:pack  # npm pack 真包解压校验全部入口、白名单与市场资产
bun run proof:ui    # Playwright 浅/深/窄屏真像素截图验收
```

延伸文档：

- [架构设计与防崩规范](docs/architecture.md)
- [客户端 UI 设计简报](docs/design-brief.md)
- [内置 `miaotu-cad` Skill SOP](docs/SKILL.md)
- [仓库工程守则](AGENTS.md)

## License

[MIT](LICENSE)
