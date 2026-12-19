# PRE 知识闭环 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 一条调查可以检索已编译的 Wiki，人工确认后的草稿经审核发布进入索引，然后才能由人关闭问题。

**Architecture:** 待编译和待审核的草稿仍只留在问题上。状态变成已发布且带正文时，编译才把它写成安装级来源页，定位是 `问题编号:知识编号`。发布保存成功后立刻按已保存的调查做一次非实时编译；编译失败则草稿退回待审核，动作记为失败。关闭要求至少一条带正文的已发布知识，不自动关闭。不部署。

**Tech Stack:** Forge UI Kit、Node resolver、Forge SQL、现有编译与混合检索。

---

### Task 1: 已发布正文进入语料

**Files:**
- Modify: `customer-service-intelligence/src/wikiCorpus.js`
- Modify: `customer-service-intelligence/src/readModel.js`
- Test: `customer-service-intelligence/src/wikiCorpus.test.js`

只有 `Published` 且有正文的知识变成来源文档。待编译草稿不进入。

### Task 2: 发布后编译，失败则退回

**Files:**
- Modify: `customer-service-intelligence/src/investigationState.js`
- Modify: `customer-service-intelligence/src/readModel.js`
- Test: `customer-service-intelligence/src/investigationState.test.js`

批准发布并保存后编译。索引写入失败时，知识回到待审核，问题保持调查中。

### Task 3: 关闭

**Files:**
- Modify: `customer-service-intelligence/src/investigationState.js`
- Modify: `customer-service-intelligence/src/readModel.js`
- Modify: `customer-service-intelligence/src/frontend/ProblemResolution.jsx`
- Modify: `customer-service-intelligence/locales/zh-CN.json`
- Modify: `customer-service-intelligence/locales/en-US.json`

没有带正文的已发布知识不能关闭。关闭后状态是 `Closed`。假设保持已确认。

### Task 4: 一条闭环

**Files:**
- Test: `customer-service-intelligence/src/preFlow.test.js`
- Modify: `docs/plans/2026-12-16-csi-development.md`

测试从已有词条检索、接受命中、确认、发布进索引，到关闭。发布前词条不存在。不部署。
