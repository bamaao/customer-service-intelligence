# 规格缺口修复 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 把 2026-12-20 对照 CSI v2.0 与 Hybrid Wiki-RAG v1.1 发现、且能在当前 Jira/Confluence Forge 应用里诚实落地的缺口补上。

**Architecture:** 规则仍放在现有 Node resolver、Forge SQL 和 UI Kit 页面。Problem 主状态改成规格第 10 章的名字，调查状态继续单独保存。SLA 只做规则基线，页面写明依据和限制，不写概率。Wiki 查询补上按章节阅读、行级原文定位、入度为 0 的孤立页和更长的有界循环。Bitbucket 工作区权限不能和 Jira 站点权限写进同一个清单，变更检索继续在无权限时返回空，并给出原因。Rovo 只暴露只读 Action，不把调查状态放进对话历史。

**Tech Stack:** Forge UI Kit、Node resolver、Forge SQL、现有 Jira / Confluence 客户端、`node --test`。

不提交，除非用户要求。不部署。不把 Bitbucket scope 写进 `manifest.yml`。

---

### Task 1: 侧栏、队列页和管理页

**Files:**
- Modify: `customer-service-intelligence/src/frontend/index.jsx`
- Modify: `customer-service-intelligence/src/readModel.test.js`
- Modify: `customer-service-intelligence/manifest.yml`
- Create: `customer-service-intelligence/src/frontend/AdminConsole.jsx`
- Modify: `customer-service-intelligence/locales/zh-CN.json`
- Modify: `customer-service-intelligence/locales/en-US.json`
- Modify: `customer-service-intelligence/src/readModel.js`

侧栏加入事件智能、分析报告、坐席工作台和管理页。清单增加 `jiraServiceManagement:queuePage` 与 `customerServiceManagement:queuePage`，队列页渲染服务工作台。管理页只读展示安装状态、已声明权限、模型是否配置、Bitbucket 因平台限制不可用。

### Task 2: Problem 生命周期

**Files:**
- Modify: `customer-service-intelligence/src/investigationState.js`
- Test: `customer-service-intelligence/src/investigationState.test.js`
- Modify: 断言 `problem.status === 'Investigation'` 的测试

`syncGaps` 之后刷新主状态：`Open`、`Investigating`、`AwaitingInformation`、`AwaitingApproval`、`InResolution`、`Validation`、`Resolved`、`Reopened`、`Closed`。旧记录里的 `Investigation` 读出来时改成 `Investigating`。验证通过且假设已确认后进入 `Resolved`，关闭仍要求已发布知识。验证失败从 `Resolved` 回到 `Reopened`。

### Task 3: 工单 SLA 风险和评论

**Files:**
- Modify: `customer-service-intelligence/src/jiraClient.js`
- Modify: `customer-service-intelligence/src/queue.js`
- Modify: `customer-service-intelligence/src/readModel.js`
- Modify: `customer-service-intelligence/src/frontend/TicketIntelligence.jsx`
- Test: `customer-service-intelligence/src/queue.test.js`
- Test: `customer-service-intelligence/src/jiraClient.test.js`
- Test: `customer-service-intelligence/src/readModel.test.js`

工单读取评论。SLA 用规则：已违约、高优先级、未分配、等待补充。没有 SLA 字段时不显示 0。页面写明这是规则判断，不是预测概率。

### Task 4: 客户 SLA、趋势和影响

**Files:**
- Modify: `customer-service-intelligence/src/customerReport.js`
- Modify: `customer-service-intelligence/src/readModel.js`
- Modify: `customer-service-intelligence/src/frontend/Customer360.jsx`
- Modify: `customer-service-intelligence/src/frontend/ManagementReport.jsx`
- Test: `customer-service-intelligence/src/customerReport.test.js`

客户页按该客户工单与队列违约工单的交集给出 SLA 计数。趋势用该客户未关闭工单数、关联 Problem 数和重复症状计数。报告页列出这些计数和依据。

### Task 5: Wiki 查询工具和状态机

**Files:**
- Modify: `customer-service-intelligence/src/wikiCorpus.js`
- Modify: `customer-service-intelligence/src/wikiAgent.js`
- Modify: `customer-service-intelligence/src/readModel.js`
- Test: `customer-service-intelligence/src/wikiCorpus.test.js`
- Test: `customer-service-intelligence/src/wikiAgent.test.js`

`readWikiPage` 可按 H2 章节读取。`inspectRaw` 支持 `#L` 行号。孤立页改为入度为 0。查询最多 8 步，扩展和原文核验可在预算内再次发生。回答里的数字若本次没有回查原文，则拒绝该答案。写回后重建 SQL 索引。

### Task 6: 调查时间线和 Bitbucket 原因

**Files:**
- Modify: `customer-service-intelligence/src/readModel.js`
- Modify: `customer-service-intelligence/src/frontend/ProblemResolution.jsx`
- Modify: `customer-service-intelligence/src/bitbucketClient.js`
- Test: `customer-service-intelligence/src/readModel.test.js`
- Test: `customer-service-intelligence/src/bitbucketClient.test.js`

`getProblemTimeline` 返回审计和任务。问题页展示时间线。Bitbucket 无权限时结果带 `reason: 'workspace_scopes_unavailable'`。

### Task 7: Rovo 只读入口

**Files:**
- Modify: `customer-service-intelligence/manifest.yml`
- Modify: `customer-service-intelligence/src/index.js`
- Create: `customer-service-intelligence/src/rovoActions.js`
- Test: `customer-service-intelligence/src/readModel.test.js`

增加 `rovo:agent` 和三个只读 Action：读工单、读问题、检索 Wiki。Action 调用现有 resolver，不确认假设，不写外部系统。

### Task 8: 全量测试

Run: `npm test` in `customer-service-intelligence`
Expected: 0 failed
