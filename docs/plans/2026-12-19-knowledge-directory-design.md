# 知识库目录页

日期：2026-12-19

## 目标

知识智能第二个标签改叫「知识库」。这一页列出已经加入的数据来源，以及 Ingest 之后写出的整份 `knowledge-base/` 目录。点开一篇文件，读它的 Markdown 正文。

## 已确认的规则

- 标签从「词条」改为「知识库」。
- 左边按真实落盘结构展开：`SCHEMA.md`、`raw/`、`wiki/index.md`、`wiki/log.md`、`wiki/lint_report.md`，以及 `sources/`、`concepts/`、`entities/`、`claims/`、`syntheses/`、`archive/`。
- 每个文件显示存储路径。中文标题落盘会被收成带哈希的文件名，旁边再标原来的标题。
- `raw/` 里的文件标出数据来源，例如 problem、confluence、text。
- 右边读当前选中文件的 Markdown 原文，包括 frontmatter。还没点文件时，提示先从左边选一篇。
- 四个数字、原文清单、知识加工流水线，以及「这次导入出的页面」扁平表，都从这一页拿掉。
- 删除仍只允许 upload、text、confluence、monitor、log、external。按钮放在对应的 `raw/` 文件上。调查、工单和已记录的代码变更留在库里，这里不能删。
- 当前用户看不见的原文和派生页不出现在目录里。`index.md` 和 `log.md` 按同一套过滤后的语料生成。
- 还没有 Ingest 结果时，目录为空，并提示先到「收录」把资料加入知识库。

## 读取

打开知识库时，`getKnowledgeIntelligence` 按当前用户过滤语料，再列出他能看见的文件。每一项带存储路径、原标题、来源、是否可删，以及删除时要用的原文 id。

点开一篇文件时，前端用路径调用 `readKnowledgeFile`。后端只接受出现在当前用户目录里的 `knowledge-base/` 路径。目录文件按过滤后的语料生成，避免 `index.md`、`log.md`、`lint_report.md` 带出看不见的页。`raw/` 和 wiki 正文先读对象存储；文件缺失时，用同一份过滤后的语料重新生成。路径不在目录里，或当前用户看不见，就不返回正文。

删除仍走 `deleteKnowledgeSource`。删掉后重新 Ingest，目录按新的 `knowledge-base/` 重列。

## 测试

- 标签文案是「知识库」。
- 入库后目录含 `raw/` 和 wiki 路径，并能读到正文。
- 看不见的 Confluence 原文及其派生页不出现在目录里，也不能按路径读出。
- 可删来源带删除标记；问题和工单原文不能删。
- 页面不再渲染四个数字、原文清单、流水线和扁平表。
