# Hybrid Wiki-RAG 缺口收口 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 在 Forge 对象存储的同一份语料里补上架构指南里还缺的编译、权限、生命周期和检索阶段，并且不把没有接入的系统假装成已连接。

**Architecture:** 编译仍由 `compileCorpus` 产出原文、词条和索引。未变化的文档不重复调用对话模型和嵌入。`wiki/index` 与 `wiki/log` 是语料里的两页，日志只追加。派生页保存来源访问条目，查询时任一受限来源不可见就整页隐藏。监控、日志和外部资料只接受显式提交的文本。Bitbucket 只把现有 `changes()` 结果收成仓库来源，不扩大清单权限。

**Tech Stack:** Forge resolver、Node 测试、Forge Object Store。这次不部署。

---

### Task 1: 增量编译、目录、概念页、H2 向量

未变化文档跳过 Ingest 和嵌入。每次编译重写 `wiki/index`，并把变更追加到 `wiki/log`。`服务：`、`产品：` 这类标注写成 `concepts/` 页。有嵌入模型时，每个 H2 另存向量；命中带上章节标题。

### Task 2: 权限感知索引

Jira、Confluence、仓库拉取的 Bitbucket 原文写入 `access`。实体、主张和综合页合并全部来源的 `access`。安装级资料（调查、上传、已记录的代码变更）不因此被隐藏。查询侧用这个并集做交集检查：任一受限来源当前不可见，派生页就不可见。过滤后的目录和日志不再列出被隐藏的词条。

### Task 3: 生命周期

同一词条正文变化时，旧正文进入 `archive/`，状态为已取代。再次被取代的旧档改为已归档。过期原文重新出现时，当前页改为已复验。检索不返回过期、已取代和已归档页。

### Task 4: 本体、重排、外部来源、Bitbucket

本体补上产品、服务、组件、症状、手册、解决方案、变更、提交和证据。倒数排名融合之后用独立的 `rerankHits` 按标题、章节和主张状态再排一次。知识页可以把正文标成监控、日志或外部资料。手动编译对最多 3 个工单号调用已有的 Bitbucket `changes()`，来源标成仓库，不再只停留在已记录证据。
