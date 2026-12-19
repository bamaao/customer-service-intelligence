# 第 5 章流程走完 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**状态：** 代码和测试已完成。`npm test` 135 项通过。这次没有部署，站点上的 `PRB-ITS-6263` 没有重跑。

**Goal:** 一条调查可以从工单原文走到关闭：证据先待决定，方案写明风险、执行人和回滚，验证记下方式，确认后的草稿带步骤、版本和影响范围，重复 Bug 不创建。

**Architecture:** 状态仍在 Node resolver 和 Forge SQL。检索命中先待决定，人接受后才成为证据或关联工单。没有仓库权限时变更和部署结果为空，不编造拉取请求。验证只有 Passed 才能确认根因。草稿只引用已经记下的字段，缺了就写 not recorded。发布仍进本应用的知识索引，不在这一次部署。

**Tech Stack:** Forge UI Kit、Node resolver、Forge SQL、现有 Jira 检索。

不包含：Problem 合并与拆分审计、监控和日志连接器、Bitbucket 权限、向 Confluence 正式空间发布、站点部署。

---

### Task 1: 方案字段

`proposeSolution` 缺少风险、执行人或回滚时拒绝写入。三者都有才写入方案，验证标准仍然必填。

### Task 2: 验证方式

`recordValidation` 的结果只接受 Passed、Failed、Inconclusive、Requires Human Review。方式只接受 support_confirmation、customer_confirmation、test_result。没有方式就拒绝。只有 Passed 打开确认缺口。

### Task 3: 知识草稿

确认时正文包含问题摘要、确认人、依据、证据编号、通过的方案步骤、风险、回滚、执行人。版本取已记下的 `ticket.version`，影响范围取已记下的组织或组件。没有就写 not recorded。

### Task 4: 一次检索未填缺口

新增 Incident 检索和 `GAP-check-incident`。`searchOpenGaps` 对每个可检索的未填缺口查一次，命中保持 pending。变更和部署没有结果时只记检索，不写证据。

### Task 5: 一条第 5 章流程

测试从工单原文走到关闭：补充版本和环境，接受 Bug、相似工单和 Incident，拒绝重复创建 Bug，内部备注和客户回复各执行一次，Confluence 草稿直接创建，验证失败后不能确认，通过后确认、发布、关闭。

### Task 6: 页面

问题页收集风险、执行人、回滚和验证方式，并可以一次检索未填缺口。中英文案都要有。
