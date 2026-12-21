# 剩余规格缺口 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 在现有 Forge 页面和 resolver 上补齐调查状态、调查控制、问题合并拆分、关系邻域、附件读取，以及检索预算、Trace 和保留策略。

**Architecture:** 状态仍写在 `investigationState.js`，经现有 Forge SQL 列持久化。不新增清单模块，不改侧栏入口，不声明 Bitbucket 权限。嵌入模型和 Vectorize 继续使用 development 环境已有的 Cloudflare 凭证。SLA 保持规则判断。第 14 章的操作落在现有 resolver，不另开 REST。

**Tech Stack:** Forge UI Kit、Node resolver、Forge SQL、`node --test`。

不提交，除非用户要求。不部署。不修改 `manifest.yml` 的入口模块。

---

### Task 1: 调查状态与控制

调查聚合状态使用 Planned、Running、PartiallyCompleted、Blocked、AwaitingHumanInput、Completed、Failed、Cancelled。旧值 Verified、AwaitingHuman、Stopped、SolutionExecuted 在读出时改写。暂停、恢复、取消、重新规划走现有问题页按钮。暂停时不领取任务。

### Task 2: 合并与拆分

人工给出原因后，把来源问题的工单、证据和关系并入目标，来源标为 Closed，并写入审计。拆分必须留下至少一张工单，新问题使用调用方给出的编号。

### Task 3: 关系邻域与附件

问题页用节点和边列出工单、证据和已记录关系。工单读取附件的编号、文件名、类型和大小，不把文件正文写入知识库。

### Task 4: 预算、Trace 和保留

每次外部检索计数，达到上限后调查状态为 Blocked。推进调查时写入 trace id。管理页可保存保留天数和检索上限。保留天数为 0 时不删除。大于 0 时，只清理超过窗口的巡检报告，不删除 Problem。
