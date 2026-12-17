# Knowledge Pipeline Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 让 Knowledge Intelligence 按显式编译运行，并把规格里能在 Forge 应用内诚实落地的源文档、主张、关系和混合检索补上。

**Architecture:** 打开知识页和搜索只读对象存储里的上次编译结果。手动按钮做全量编译：已保存 Problem、队列工单正文、Confluence 页面正文、上传的文本文档、已记录的拉取请求证据。每小时定时任务只刷新已保存的 Problem、上传和已记录拉取请求，并保留上次手动拉取的 Jira / Confluence 原文。稠密向量仍只在传入 `kind === 'dense'` 的嵌入函数时进入融合。不新增 Bitbucket 权限。

**Tech Stack:** Forge UI Kit、Node resolver、Forge Object Store、现有 Jira / Confluence 客户端。

---

### Task 1: 编译契约

主张、类型化实体、关系、过期页，以及没有嵌入模型时链接图也进入倒数排名融合。

### Task 2: 触发分开

`getKnowledgeIntelligence` 和 `searchWiki` 不编译。`compileKnowledge` 手动编译。`compileScheduledKnowledge` 给定时任务。

### Task 3: 源文档

Confluence 读取正文。Jira 队列工单带描述进入原文。已记录的 pull request 进入原文。没有 Bitbucket 读取权限。

### Task 4: 上传

知识页提交 `.txt`、`.md`、`.csv`、`.log` 或粘贴的正文，存进对象存储，并立刻手动编译。

### Task 5: 可见范围

不能搜索 Confluence 的账号看不到 Confluence 来源的页面。编译结果本身仍是安装级一份。
