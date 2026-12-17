# Hybrid Wiki-RAG 控制层 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 把对话模型接到 Ingest、Query、Lint，规则编译和引用校验仍是失败时的退路。

**Architecture:** Cloudflare Workers AI 的 `@cf/meta/llama-3.3-70b-instruct-fp8-fast` 使用已有的 `CLOUDFLARE_ACCOUNT_ID` 与 `CLOUDFLARE_API_TOKEN`，出站主机仍是 `api.cloudflare.com`。该模型页标明标准推理零数据保留，且不把内容用于训练。没有这两项变量时，三条环都不发请求。Gemini 对话模型不接，避免工单和 Confluence 正文走免费档。`bge-m3` 继续只做稠密向量。模型抽出的主张保持“已记录”，不能写成已确认。Query 的写回要单独接受，搜索本身不改词条。

**Tech Stack:** Forge resolver、`@forge/api` 的 `fetch`、Node 测试。

---

### Task 1: 编译模型客户端

**Files:**
- Create: `customer-service-intelligence/src/compiler.js`
- Test: `customer-service-intelligence/src/compiler.test.js`
- Modify: `customer-service-intelligence/src/index.js`

没有 Cloudflare 变量时返回 `null`。有变量时 `complete`、`ingest`、`route`、`audit` 都 POST 到 `https://api.cloudflare.com/client/v4/accounts/{account}/ai/run/@cf/meta/llama-3.3-70b-instruct-fp8-fast`。非 2xx 抛错。`ingest` / `route` / `audit` 只接受可解析的 JSON。

### Task 2: Ingest

**Files:**
- Create: `customer-service-intelligence/src/wikiAgent.js`
- Modify: `customer-service-intelligence/src/wikiCorpus.js`
- Test: `customer-service-intelligence/src/wikiAgent.test.js`

每次编译最多把 4 篇未过期原文（每篇 1200 字）交给 `model.ingest`。综合页必须带上原文定位和每条证据编号，否则保留规则综合。模型新增的实体和主张也必须带同一处定位。主张状态固定为已记录。原文里没有已确认假设时，综合里出现“已确认”则丢弃。只有 `complete`、没有 `ingest` 的旧调用仍走现有蒸馏。

### Task 3: Query

**Files:**
- Modify: `customer-service-intelligence/src/wikiAgent.js`
- Modify: `customer-service-intelligence/src/readModel.js`
- Modify: `customer-service-intelligence/src/frontend/KnowledgeIntelligence.jsx`

`searchWiki` 先混合检索。有 `model.route` 时最多 3 步：`expand` 只沿链接扩一次（最多 2 跳），`raw` 只回看一次原文，`answer` 里的每一处 `[来源: …]` 都必须落在本次读到的定位或页面上，否则不返回回答。没有模型时只返回命中。写回是 `writeBackKnowledge`：文本里至少有一处真实原文定位才写入 `syntheses/`，并标明不是已验证事实。

### Task 4: Lint

**Files:**
- Modify: `customer-service-intelligence/src/wikiAgent.js`
- Modify: `customer-service-intelligence/src/wikiCorpus.js`

每次编译都做静态巡检：断链、没有任何入链也没有出链的页、对不上 `raw` 的引用。有 `model.audit` 时再抽最多 6 页做语义审计，只保留 `stale` / `conflict` / `overlap` 且页面真实存在的发现。发现不改词条、不确认假设。

### Task 5: 页面与计划状态

知识页显示编译模型、Lint 计数、查询回答和“写入综合页”。中英文案都要有。更新 `docs/plans/2026-12-16-csi-development.md`。不新增清单权限，不部署，除非随后明确要求部署。
