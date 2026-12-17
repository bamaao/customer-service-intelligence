# 代码变更、部署记录与客户通知 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 调查可以读取当前用户在 Bitbucket 上能对上工单号的拉取请求、提交和部署，并在批准后发表一条公开回复，让 Jira Service Management 按“公开评论已添加”通知客户。

**Architecture:** Forge 不能调用 Jira 内部的 `/rest/dev-status`。代码和部署走 Bitbucket Cloud REST，范围是最多 2 个工作区和每个工作区最近 5 个仓库，每类最多 5 条。对不上工单号、也不是已匹配提交的部署不保留。命中先待决定，接受后只是证据和“相关”关系。没有 Bitbucket 权限时返回空列表，不编造记录。客户回复在批准后以当前用户身份调用 `POST /rest/servicedeskapi/request/{key}/comment`，`public: true`。评论编号写入结果。服务台通知是否送达取决于该项目的客户通知设置和客户自己的订阅，应用不把邮件编号写成已送达。这次不部署。

**Tech Stack:** Forge UI Kit、`@forge/api` 的 `requestBitbucket` 与 `requestJira`、Node 测试。

---

### Task 1: Bitbucket 读取

**Files:**
- Create: `customer-service-intelligence/src/bitbucketClient.js`
- Test: `customer-service-intelligence/src/bitbucketClient.test.js`
- Modify: `customer-service-intelligence/manifest.yml`

清单增加 `read:repository:bitbucket`、`read:pullrequest:bitbucket`、`read:pipeline:bitbucket`，Bitbucket 兼容性为非必需。工作区接口返回 401 或 403 时，三类结果都是空的。

### Task 2: 调查缺口

**Files:**
- Modify: `customer-service-intelligence/src/investigationState.js`
- Modify: `customer-service-intelligence/src/readModel.js`
- Modify: `customer-service-intelligence/src/index.js`
- Test: `customer-service-intelligence/src/sourceFlow.test.js`

新增 `check_change` 和 `check_deployment`。变更缺口只接受 `pull_request` 和 `commit`，部署缺口只接受 `deployment`。证据类型加入 commit 和 deployment。

### Task 3: 公开回复

**Files:**
- Modify: `customer-service-intelligence/src/jiraClient.js`
- Modify: `customer-service-intelligence/src/readModel.js`
- Modify: `customer-service-intelligence/src/investigationState.js`
- Modify: `customer-service-intelligence/manifest.yml`

清单增加 `write:servicedesk-request`。批准后的客户回复只发表一次公开评论。拒绝、失败或重复批准都不写成已通知。假设保持未确认。

### Task 4: 页面与计划

问题页可以记录提交和部署，并说明公开回复依赖服务台通知设置。中英文案都要有。更新开发计划。不部署。
