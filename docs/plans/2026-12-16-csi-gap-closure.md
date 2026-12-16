# CSI 缺口收口 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 把 v2 验收里能在现有 Forge 应用中诚实补上的缺口做成可恢复行为：工单文本观察、证据溯源、证据缺口任务、关系类型、人工确认根因、创建 Bug 前查重，以及用报告人区分客户。

**Architecture:** 规则和状态仍在 Node resolver 与 Forge SQL。观察只来自工单原文，标成观察，不生成结论。假设只有在验证通过且有确认人时才变成 Confirmed。关联只使用 reported_as、correlation、references，不写 caused_by。没有报告人时不编造客户。不接入模型，不新增 Bitbucket 权限，这次不部署。

**Tech Stack:** Forge UI Kit、Node resolver、Forge SQL、现有 Jira REST 客户端。

---

### Task 1: 工单文本观察

从摘要和描述提取症状、版本、HTTP 错误码和环境。写入 `understanding`，并带来源说明。不写 `conclusion`。

### Task 2: 证据缺口、关系与溯源

Problem 保存 `gaps` 和 `relationships`。缺口随证据变化更新。证据可带采集时间、定位和 `acting_user`。关系不是因果。

### Task 3: 人工确认根因

`confirmHypothesis` 要求该假设已有 Passed 的验证、确认人和依据。诊断和审核不能确认。确认后问题不关闭。

### Task 4: 创建 Bug 前查重

`create_bug` 先搜索 Bug。有命中则不写入。没有命中才进入审批，批准后创建一次，并把新 Bug 记为证据而不是根因。

### Task 5: 按报告人查看客户

队列工单带有 reporter 时，客户页按报告人分开。没有 reporter 时保持整队列视图。SLA 仍是计数，不把队列违约算到某个报告人身上。

### Task 6: 工单创建时打开调查

`avi:jira:created:issue` 调用 `openProblem`，问题编号是 `PRB-{issueKey}`。没有 issue key 则不写。这次只改清单和代码，不部署。

### Task 7: 页面

工单页展示观察并可以从现场工单打开调查。问题解决页展示缺口、关系、确认和创建 Bug。客户页在有报告人时列出他们。
