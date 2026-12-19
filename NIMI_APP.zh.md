# 思源笔记（SiYuan）— 本地优先块级个人知识库

思源笔记在 Nimi 桌面端内直接运行原版上游 Go + SQLite FTS5/SQLCipher 内核与完整 Webpack 桌面端块编辑器。无需账号登录或外部服务器，即可在本地创建多级笔记本、编写块级双链笔记、执行实时 SQLite 块查询、进行 FSRS 间隔复习，并按需打开 **Knowledge Copilot** 借助 Nimi AI 进行基于实时知识库的问答、总结与写作。

## 快速上手

1. **开箱即用的本地原版内核** — 启动时自动在仅本机可见的 `127.0.0.1` 随机端口上运行内置 `siyuan-kernel`，使用独立的工作空间目录与每次启动动态生成的访问口令，不与本机其他思源实例冲突。
2. **块级编辑与双链组织** — 在左侧文档树中创建笔记本和文档，使用 Protyle 块编辑器编写 Markdown、插入 `((块引用))`、查看反链与大纲、渲染公式与图表并浏览知识图谱。
3. **实时 SQLite 块查询** — 支持思源原生 SQL 嵌入块，也可在 **Knowledge Copilot → SQL** 标签页中自然语言生成只读 `SELECT` 查询并直接实时检索 SQLite 块索引。

## 按需 AI 知识副驾驶（Nimi Runtime）

点击右下角悬浮 **Copilot** 按钮（或按 `Alt+K`）即可按需调用已连接 Nimi PC 的 `assistant` 文本生成槽位：

- **Q&A（知识库问答）** — 严格基于当前工作空间中的笔记本与实时检索块作答，并标注 `((块 ID))` 引用。
- **Summarize（文档总结）** — 读取选定思源文档的实时 Markdown 内容，提炼要点、行动项与双链建议。
- **Draft（大纲与笔记起草）** — 生成结构化 Markdown 内容，并支持一键 **Create Note in SiYuan**（新建文档）或 **Append to Selected Doc**（追加块到选定文档）。
- **SQL（块查询助手）** — 生成合法只读 SQLite 查询并一键实时预览查询结果。

未连接 Nimi PC 或未配置模型槽位时，所有本地思源编辑、检索与闪卡功能均可照常离线使用。

## 跨应用知识库集成

连接 Nimi Runtime 后，思源笔记通过 `io.github.nimiplatform.siyuan.knowledge.v1` 向经 Nimi Home 逐项授权的本地应用开放实时内核能力：

- `knowledge.list_notebooks`（只读）— 列出当前思源工作空间中的笔记本。
- `knowledge.search_blocks`（只读）— 通过思源实时 SQLite 索引按关键词、笔记本或块类型检索块。
- `knowledge.append_note`（写入）— 在本地思源工作空间中新建 Markdown 文档或向指定文档追加 Markdown 块。

## 数据与隐私

- **本机操作系统存储**：思源工作空间（`siyuan-workspace/`，包含笔记本、`.sy` 文档、附件资源、历史快照及 `temp/siyuan.db` SQLite 索引）和内核配置目录（`siyuan-home/`）保存在本机 Electron `userData` 目录中，不按 Nimi 账号隔离。
- **本机环回隔离**：内置 Go 内核仅绑定 `127.0.0.1` 随机端口并禁用固定 6806 端口（`--fixed-port=false`），每次启动生成独立随机访问口令并仅由 Electron 主进程持有。
- **无遥测采集**：应用不主动发送第三方遥测；仅当你在 **Knowledge Copilot** 中主动提交请求时，相关提示词与检索到的工作空间上下文才会发送给本地配置的 Nimi Runtime 模型槽位。

## 局限说明

- 本安装包未内置 ONNX 本地 OCR 模型与外部 Pandoc 可执行文件；常规 Markdown、HTML 与思源 `.sy` 文档编辑导出功能均可直接使用。
- 第三方云端同步（WebDAV/S3）或集市插件下载需由用户在思源设置中主动配置网络后使用。

## 帮助与上游项目

- Nimi 适配问题反馈：https://github.com/nimiplatform/siyuan/issues
- 上游思源笔记项目（AGPL-3.0 协议）：https://github.com/siyuan-note/siyuan
- 官方社区与文档：https://b3log.org/siyuan
