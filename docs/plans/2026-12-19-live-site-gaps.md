# 真站点缺口修复 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 修掉 2026-12-19 在 `one-atlas-jjmz.atlassian.net` 走通订单 API 504 案卷时看到的 11 个产品缺口，让检索、接入、备注、验证和知识抓取按真实站点行为工作。

**Architecture:** 规则仍放在 `queue.js`、`jiraClient.js`、`readModel.js`、`issueIntake.js` 和 `investigationState.js`。检索用版本、错误码和首个产品词，不再把客户名和摘要前五个词全部 AND 在一起。事件类型同时匹配 `Incident` 和 `[System] Incident`。组织字段读取 `customfield_10002`。JSM 备注走服务台内部评论。相似工单只提示已有 Problem，由人决定关联，不自动合并。Bitbucket 失败时缺口保持打开，不让整次检索变成 Forge 400。

**Tech Stack:** Forge UI Kit、Node resolver、现有 Jira / Confluence / Bitbucket 客户端、`node --test`。

不提交，除非用户要求。修完后部署到 development，再在站点上核对 ITS-6267 / ITS-6268。

---

### Task 1: 相似工单、Bug、事件检索

**Files:**
- Modify: `customer-service-intelligence/src/queue.js`
- Test: `customer-service-intelligence/src/queue.test.js`
- Modify: `customer-service-intelligence/src/readModel.js`（把 description 传给 JQL）
- Modify: `customer-service-intelligence/src/preFlow.test.js`（事件 JQL 断言）

**行为:**
- `searchTerms` 保留 `3.2.1` 这类版本号。
- 有版本和错误码时，检索词是首个产品词 + 版本 + 错误码，不含客户名。
- `bugJql` 使用 `issuetype in (Bug, 缺陷)`。
- `incidentJql` 使用 `issuetype in (Incident, "[System] Incident")`。
- ITS-6268 摘要能命中 ITS-6267；订单 API 504 能命中 PLAT-33510。

### Task 2: 读取组织字段

**Files:**
- Modify: `customer-service-intelligence/src/jiraClient.js`
- Test: `customer-service-intelligence/src/jiraClient.test.js`
- Modify: `customer-service-intelligence/src/issueIntake.js`
- Test: `customer-service-intelligence/src/issueIntake.test.js`

**行为:**
- `issue()` 和队列搜索请求 `customfield_10002`。
- `normalizeIssue` 从 `fields.organization` 或 `fields.customfield_10002` 得到 `{ id, name }`。
- 接入事件同样读取 Organizations 字段。

### Task 3: 工单智能页补齐证据和已有 Problem

**Files:**
- Modify: `customer-service-intelligence/src/readModel.js`
- Modify: `customer-service-intelligence/src/queue.js` `buildLiveTicket`
- Modify: `customer-service-intelligence/src/frontend/TicketIntelligence.jsx`
- Test: `customer-service-intelligence/src/readModel.test.js`
- Modify: `customer-service-intelligence/locales/zh-CN.json`、`en-US.json`

**行为:**
- 工单页检索相似工单、Bug、事件和 Confluence。
- 上下文显示组织。
- 若该工单已挂在某个 Problem 上，返回该 `problemId`，按钮进入已有问题，不再默认新建 `PRB-{key}`。

### Task 4: JSM 备注写成内部评论

**Files:**
- Modify: `customer-service-intelligence/src/jiraClient.js`
- Test: `customer-service-intelligence/src/jiraClient.test.js`

**行为:**
- `addComment` 调用 `/rest/servicedeskapi/request/{key}/comment`，`public: false`。
- 客户回复仍是 `public: true`。

### Task 5: 验证步骤和文案

**Files:**
- Modify: `customer-service-intelligence/src/investigationState.js`
- Test: `customer-service-intelligence/src/investigationState.test.js`
- Modify: `customer-service-intelligence/src/frontend/ProblemResolution.jsx`
- Modify: locales

**行为:**
- `Requires Human Review` 把解决验证标成进行中，说明使用 locale key。
- 方案状态徽章显示翻译后的验证结果，不直接显示英文枚举。

### Task 6: 关系标签

**Files:**
- Modify: `customer-service-intelligence/locales/zh-CN.json`、`en-US.json`

**行为:**
- 补上 `problem.relation.similarity`、`dependency`、`affected_by`。

### Task 7: 缺口检索超时和 Bitbucket 400

**Files:**
- Modify: `customer-service-intelligence/src/bitbucketClient.js`
- Modify: `customer-service-intelligence/src/readModel.js`
- Test: `customer-service-intelligence/src/bitbucketClient.test.js`、`preFlow.test.js`

**行为:**
- Bitbucket 未连接、401、403、404 或其他请求失败时返回空变更，不抛到 resolver。
- `searchOpenGaps` 和 `searchProblemGap` 单个缺口失败时记下空命中并继续，不让整次调用变成 Forge 400。
- `searchOpenGaps` 仍检索全部未填缺口，但每个外部调用失败不影响其余缺口。

### Task 8: Confluence 抓取这一篇

**Files:**
- Modify: `customer-service-intelligence/src/jiraClient.js`
- Test: `customer-service-intelligence/src/jiraClient.test.js`

**行为:**
- 先读 `/wiki/rest/api/content/{id}?expand=body.storage`。
- 失败或正文为空时改读 `/wiki/api/v2/pages/{id}?body-format=storage`。
- 站点上该页用用户会话可以读到；应用侧补上第二条可读路径。

### Task 9: 编译不吸入未加入的遗留上传

**Files:**
- Modify: `customer-service-intelligence/src/readModel.js`
- Test: `customer-service-intelligence/src/readModel.test.js`

**行为:**
- ingest 只编译 `processing` 的上传，以及已经在语料中的文档。
- 状态仍是 `saved`、且尚未点“加入知识库”的遗留文档不进入本次编译。

### Task 10: 第二张同类工单不自动再开 Problem

**Files:**
- Modify: `customer-service-intelligence/src/issueIntake.js`
- Test: `customer-service-intelligence/src/issueIntake.test.js`
- Modify: `customer-service-intelligence/src/readModel.js`、`TicketIntelligence.jsx`

**行为:**
- 接入时若已有未关闭 Problem 的版本和错误码相同，不新建 `PRB-{newKey}`。
- 工单页提示候选 Problem，由人选择关联或新建。
- 不按客户名自动合并。

### Task 11: 测试、部署、站点复核

- Run: `npm test` in `customer-service-intelligence`
- Deploy development
- 核对：ITS-6268 工单页、PRB-ITS-6267 关系标签和验证步骤、知识页抓取、客户 360 是否出现组织
