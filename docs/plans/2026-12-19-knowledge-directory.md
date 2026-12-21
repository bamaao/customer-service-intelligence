# 知识库目录页 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 把知识智能第二个标签改成「知识库」，列出已加入的数据来源和 Ingest 后的 `knowledge-base/` 目录，并可读正文。

**Architecture:** `getKnowledgeIntelligence` 在过滤后的语料上生成 `libraryFiles`。新增 `readKnowledgeFile`，只返回当前用户目录里的路径。前端左边按文件夹列目录，右边显示 Markdown 原文。删除仍走现有 `deleteKnowledgeSource`。

**Tech Stack:** Forge UI Kit、`readModel.js`、`knowledgeFiles.js`、`node --test`。

设计依据：`docs/plans/2026-12-19-knowledge-directory-design.md`。

不提交，除非用户要求。继续在 `g:\apps\autowiki` 当前目录做。

---

### Task 1: 目录清单

**Files:**
- Modify: `customer-service-intelligence/src/knowledgeFiles.js`
- Modify: `customer-service-intelligence/src/readModel.js`
- Modify: `customer-service-intelligence/src/wikiCorpus.js`
- Test: `customer-service-intelligence/src/readModel.test.js`

**Step 1:** 写失败测试：入库后 `libraryFiles` 含 `knowledge-base/raw/`、`knowledge-base/wiki/index.md`、`sources/`，raw 项带 `source`。

**Step 2:** `npm test`，确认失败。

**Step 3:** 实现 `libraryFiles(corpus)`，并在 `readKnowledge` 返回。

**Step 4:** `npm test`，确认通过。

### Task 2: 读正文和权限

**Files:**
- Modify: `customer-service-intelligence/src/readModel.js`
- Test: `customer-service-intelligence/src/readModel.test.js`

**Step 1:** 写失败测试：可读 raw 正文；看不见的路径 `found: false`；问题和工单 raw 不可删。

**Step 2-4:** 红绿循环。

### Task 3: 页面

**Files:**
- Modify: `customer-service-intelligence/src/frontend/KnowledgeIntelligence.jsx`
- Modify: `customer-service-intelligence/locales/zh-CN.json`
- Modify: `customer-service-intelligence/locales/en-US.json`
- Test: `customer-service-intelligence/src/readModel.test.js`

标签改为知识库。左边目录，右边正文。拿掉数字、原文清单、流水线和扁平表。

### Task 4: 全量测试

`npm test`，0 失败。
