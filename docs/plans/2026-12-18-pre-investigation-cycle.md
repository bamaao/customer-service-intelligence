# PRE 动态调查 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**状态：** 代码和测试已完成。`npm test` 139 项通过。2026-12-18 已部署到 development 8.11.0，站点 `one-atlas-jjmz.atlassian.net` 的安装仍是主版本 8，状态为 Up-to-date。没有重新走 `PRB-ITS-6263`。

**Goal:** 一条调查能按证据缺口规划任务，并行领取互不依赖的任务，超时后重试，超过次数进入死信，并区分调查结束、等待人工、方案已执行和已验证。

**Architecture:** 可执行任务放在 `investigation.tasks`，和原来的审计任务分开。命中仍先待决定。因果和修复关系只能由人带依据写入。验证失败会提高调查深度并再规划一轮。没有监控或日志连接器时，这两类验证只接受人提交的观测原文。

**Tech Stack:** Node resolver、Forge SQL、现有检索。

不包含：真实监控、日志、复发系统连接，以及 Problem 合并。这次不部署。

---

### Task 1: 证据时间和假设字段

证据分开保存事件时间和采集时间。假设保存影响范围、置信度和解释。验证通过后假设变为 Supported，人确认后才是 Confirmed，并记下确认时间。人可以拒绝假设。

### Task 2: 关系类型

自动关联仍只使用相似、相关、引用、报告为、依赖和受影响。`caused_by` 和 `fixed_by` 必须有确认人、依据和证据编号。

### Task 3: 调查循环

规划一轮任务。代码变更任务依赖 Bug 检索。已有 Incident 时相关检索优先。运行时领取有限个互不依赖的任务。租约过期重试，超过次数记为 DeadLetter。可以取消。深度或任务数到达上限后停止。

### Task 4: 停止和验证

缺版本时状态是等待人工。验证失败重新规划，不关闭问题。验证通过是已验证。业务动作已执行且没有未完成检索时是方案已执行。监控、日志、事件状态和复发只接受人写下的观测。

### Task 5: 保存和页面

这些任务和字段写入 Forge SQL，问题页能推进一轮调查。
