# 思绪工坊存档

## 能力检查

本 skill 不持有应用连接或凭据。优先发现当前宿主已经开放的正式笔记、表格、附件和能力查询工具／API；工坊内置 Agent 复用当前任务授权，不要求启动外部 CLI 或重新配对。外部宿主可用 `fpl`、正式 Python SDK 或已授权 API，不硬编码安装路径，也不读取应用私有数据库。

使用 CLI 时先看 `fpl --help`、`fpl status` 和当前操作契约；不同安装的 CLI 可能连接旧服务或具有不同参数，不能照搬其他版本的配对选项。确需连接时读取 `fpl connect --help` 并按 App 当前流程处理，已有授权直接复用。单个 CLI 的连接失败不阻止使用当前可用的正式宿主工具／API。

```bash
fpl status
fpl operations thought.knowledge_bases
fpl operations thought.create_note
fpl operations thought.apply_note_operations
fpl operations thought.apply_multitable_operations
fpl operations thought.attachments
```

上述为外部 CLI 的能力查询示例；内置工具／SDK／API 使用等价正式操作，以运行中 App 的契约为准。无需额外调用模型写作接口，宿主 Agent 可以直接组织正文。所有正式入口均不可用时继续本地调研、明确存档待完成；不要声称已保存。多维表格操作不可用时用普通笔记表格降级，恢复能力后再迁移；图片能力缺失也按图文验收要求标记缺口。

## 项目树

工坊已在正文上方显示文档标题。创建／更新时标题只放 `title` 字段，正文从范围、摘要或章节开始，不再次插入同名／近义一级标题。MDX 模板的 `meta.title` 属于标题元信息；独立预览可以显示一次，写入正文时剥离该展示层。不得把模板占位内容当作已完成分析。

用户指定知识库下创建普通父笔记「某主题调研」，它直接是报告草稿。其子文档包含「调研台账」（kind=multitable），必要时再创建「资料摘录」「阶段记录／实验记录」。不另建项目首页或第二篇报告，不为每次任务新建知识库，也不创建没有内容的子文档。

父笔记开头说明范围、当前判断与尚未验证的条件；主体是总报告，末尾是未决问题、逐篇报告索引、相关子文档与继续行动。每篇收录文章创建一份普通子笔记「S ID · 标题 · 调研报告」，使用 `assets/source-report.mdx`（原 `.md` 保留兼容）；仓库和短讨论可精简，但不能只留一行摘要。受限线索不冒充已分析文章。用参考资料表中真实 note ID 定位每篇报告，续做不重复创建。

阶段、审阅反馈是普通正文内容，修改沿用已有历史。JSON 记录按需作为附件保留，技术性的同步状态只供 Agent 处理。只有上传与正文引用回读成功才记录已存档。

## 正式操作顺序

1. `thought.knowledge_bases` 读取并核对用户目标；`thought.knowledge_base` / `thought.directory` 得到最新库 revision。续做先取现有文档，不靠标题反复创建。
2. 以 `thought.create_note` 创建父笔记及子文档，带 `expected_knowledge_revision`；每次结构写入后采用响应／回读得到的新 revision。记录真实 note ID，home_note_id 与 report_note_id 默认相同。
3. 用 `thought.convert_markdown` 转正文，检查 warnings。更新优先 `thought.apply_note_operations`，带 revision 与新的 request ID；只有读完当前内容、合并用户修改后才能整篇 `put_note`，并保留 title、tags、favorite、pinned、schema_version、parent_id 等现有元信息。
4. 多维文档先 `thought.get_multitable` 并分页查询当前记录，以 `thought.apply_multitable_operations` 写入 `table.put` / `records.put`。同一批次原子操作带 `expected_revision`。按 [多维表格组织](multitable.md) 使用 `assets/ledger-tables.json` 中需要的模板，不覆盖用户已有字段与视图；不能把 structure 响应当成完整记录。
5. 通过当前公开上传操作保存原图／PDF 证据截图，再按当前编辑器图片节点契约把真实素材引用嵌入逐篇报告。回读确认后，保存台账中 F／E 及报告引用；总报告就近复用关键图片，不能以表格索引或附件下载链接代替展示。正式契约不支持图片嵌入或上传失败时保留阶段稿与缺口，不直接改业务存储。
6. 先保存台账与逐篇报告，再更新父笔记总报告及索引。跨文档不是一个事务，逐项确认，部分失败留在 pending。报告需要嵌入精简表格时使用已存在的 multitableView 节点，引用真实 noteId/tableId/viewId，不复制一份脱离原表的数据。
7. 回读总报告、每篇报告、表结构与分页记录，检查业务 ID、原文证据截图、关键图表可读性、图片实际嵌入、视图和附件引用。总报告及逐篇报告均须通过 [图文交付核对](reporting.md#交付前核对)。最后打开普通父笔记，不创建专用调研页面。

## 失败与恢复

- 409：读取最新状态，保留用户改动并显式合并；没有确定合并方案时保存草稿并报告冲突。不得只换 revision 后重放整篇内容。
- 创建请求超时：先读取目录定位真实结果，不能盲重试创建。表批次响应丢失先查询稳定记录 ID 与内容，再决定是否需要补写。
- 上传或保存部分失败：当前阶段仍 pending；保留已有资源 ID 与未完成操作，恢复时只补未确认部分。不得谎报 synced。
- 用户审阅意见是输入，保存在独立小节或记录。报告修订引用新证据，不自动清除用户意见、历史或旧附件。

上述全部复用既有 API 与笔记界面，没有新建调研 App、后台运行服务或专用 UI。v0.2 预览展示普通父笔记、多维台账与正文嵌入的内容组织方式。
