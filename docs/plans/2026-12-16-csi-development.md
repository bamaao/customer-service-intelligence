# Customer Service Intelligence 开发计划

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 在已有 UI Kit 页面上，按 v2 路线把 Customer Service Intelligence 做成可恢复的客服智能应用。

**Architecture:** 页面继续用 Forge UI Kit，不改 Custom UI。Node resolver 只做入口、用户身份和调用转发。Problem Resolution Engine 与 Hybrid Wiki-RAG 放在 Rust + Axum 服务里，以后以 Forge Container 部署。容器无状态；调查状态和知识产物最终进 Forge SQL 与 Object Store。

**Tech Stack:** Forge UI Kit、`@forge/react` resolver、Rust、Axum、Forge Container（Preview）、Forge SQL、Forge Object Store。

**参考：** `Customer_Service_Intelligence_v2.0.md` 第 8、18、19 章。页面原型在 `pages/`。Forge 应用目录是 `customer-service-intelligence/`。Axum 服务在并列的 `csi-service/`，不放进应用目录，避免被 `forge deploy` 打包。

---

## 已完成

UI Kit 页面和左侧导航已经接上，数据来自 resolver 里的样例快照：

- Service Workspace
- Ticket Intelligence
- Problem Resolution
- Customer 360
- Knowledge Intelligence
- 页面之间的关系

应用已注册，并安装在演示站点 `one-atlas-jjmz.atlassian.net` 的 Jira 和 Confluence 上。`development` 环境当前是 6.2.0，服务 key 是 `csi`。这次改动还没有部署。

`csi-service` 已有 Problem 调查状态。`PRB-00128` 的步骤、证据、假设放在可替换的 `InvestigationStore` 后面，当前实现是进程内 `MemoryStore`。诊断和人工审核只追加任务与审计，假设保持未确认。

页面仍然只调用 resolver。resolver 在容器可用时用 `invokeService('csi')` 转发五个读接口；容器不可用时返回原来的样例读模型。

## 约束

- 事实、推断、假设必须分开。诊断和人工审核不能把假设改成已确认根因。
- 长任务拆成可恢复步骤。服务重启后从持久化状态继续，不靠页面内存。
- Forge Functions 保持 Node.js。容器内不使用 `@forge/*` SDK，访问 Forge 存储走 REST。
- 在 Forge 上注册并创建容器仓库之前，不把 `services` 写进 `manifest.yml`。第一次加入会提升应用主版本，而且服务 key 不能自行改名或删除。
- 没有 Jira 站点时，不假装已经接通 JSM。样例数字保持为样例。

## 顺序

### 1. 读模型服务（已完成）

`csi-service/` 已提供 `GET /health` 和五个读接口。JSON 字段与现有页面一致。`cargo test` 9 项通过，包括假设仍为待验证、没有调查步骤的 Problem、未知对象。页面 resolver 仍使用同一份样例，等容器调用接上后再切换。

### 2. 调查状态（已完成）

`GET /v1/problems/{id}/investigation` 返回步骤、证据、假设、任务和审计。`POST /v1/problems/{id}/diagnostics` 与 `POST /v1/problems/{id}/reviews` 只追加任务和审计记录。假设 A 保持 `Under Investigation`，假设 B 保持 `Proposed`，不会写成 `Confirmed`。没有调查快照的 Problem 返回 `no_investigation`，未知 Problem 返回 `unknown_problem`。存储接口是 `InvestigationStore`，默认 `MemoryStore`。`cargo test` 14 项通过。

### 3. Resolver 转发（已完成）

页面仍然只调用 resolver，不直接请求容器。resolver 通过 `@forge/api` 的 `invokeService('csi', { method: 'GET', path })` 转发 workspace、ticket、problem、customer、knowledge。Forge 报 `INVALID_CONTAINER_SERVICE_ERR` 或 `API_NOT_READY_ERR` 时返回同一形状的样例。容器返回的 HTTP 错误不会被样例盖住。`npm test` 10 项通过。

### 4. 注册与容器（已完成）

应用名称是 Customer Service Intelligence，个人开发者空间同名。`development` 先以 2.0.0 部署成功，随后才把 `services` 写入清单。镜像 `20261216.1` 是 `linux/amd64`，进程用户 `1000:1000`，`GET /health` 返回 200，标签不是 `latest`。带服务的部署是 3.0.0，并确认了主版本升级。服务 key 与容器 key 都是 `csi`，之后不能自行改名或删除。

### 5. Phase 1：客服智能基础（已完成）

接通授权范围内的 JSM 工单、相似工单和 Confluence 检索。工作台数字改为队列统计，不再用手写样例冒充实时数据。补上权限过滤和基础审计。JSM 工单面板仍用 UI Kit。

演示站点是 `one-atlas-jjmz.atlassian.net`。development 4.0.0 已安装到该站点的 Jira 和 Confluence。已安装时，resolver 用 `asUser()` 读取当前用户能看到的 JSM 队列：未关闭、高优先级、未分配，以及 `"Time to resolution" = breached()` 能查到的 SLA 风险。SLA 字段不存在时不显示这个数字。工单页读取该工单、相似工单和 Confluence 页面；相似结果和页面只作为证据，不写成结论。权限不够时返回 `permission_denied`，不用样例分析顶替。没有安装，或某个读取被显式拒绝时，工作台和工单仍返回标明 `sample` 的样例，并带 `read_workspace` 或 `read_ticket` 审计。JSM 工单面板是 UI Kit 的 `jira:issuePanel`。Confluence 全局页只为了把应用安装到 Confluence，以便检索页面。`npm test` 32 项通过。

### 6. Phase 2：问题解决引擎（已完成）

Problem、Investigation、Evidence 和任务依赖记在 Forge SQL。容器没有 Forge SQL 的接口，所以读写都在 Node resolver 里；容器继续无状态。已安装时，问题解决页读 SQL。没有记录时返回 `found: false`，不拿样例 PRB-00128 顶替。未安装时仍返回标明 `sample` 的样例，并且不写入。

打开调查、关联工单、记录诊断和提交审核都会写回同一条 Problem。关联工单是幂等的，不重置步骤，也不把假设写成已确认。诊断和审核只追加任务；后一个任务的 `dependsOnTaskId` 指向前一个任务。下一次读取从 SQL 恢复这些任务和工单。Jira 安装和 Confluence 安装各自有一份 SQL，问题解决以 Jira 应用里的记录为准。

表由 `migrationRunner` 创建，并在第一次读写前再跑一遍，不等待每小时的定时触发。development 已部署 5.0.0，主版本升级来自新增 `sql` 模块。`npm test` 38 项通过。

### 7. Phase 3：根因与方案（已完成）

假设保存支持证据和反向证据的编号，状态只到 `Proposed` 或 `Under Investigation`。方案必须带验证标准，缺了标准不会写入。验证失败把问题状态留在 `Investigation`，解决验证步骤回到待开始。验证通过也不关闭问题，也不把假设写成已确认。Incident、Bug、PR 只新增证据；重复记录同一来源不会变成根因。

这些记录继续写在 Forge SQL，下一次读取能恢复证据、假设和方案。development 已部署 5.1.0。`npm test` 41 项通过。

### 8. Phase 4：受控动作与知识回写（已完成）

JSM 备注、Bug 关联和状态变更先进入待审批，批准后才以当前用户身份写一次 Jira。Confluence 草稿可以直接创建，并生成一条待编译的知识记录。知识要先提交审核，发布本身是高风险动作，批准后才变成已发布。客户回复即使批准也不会向客户发送通知。拒绝或失败都不写成已完成。同一个幂等键不会产生第二次写入。这些动作不把假设改成已确认，问题在执行后回到调查。

development 已部署 6.0.0。主版本升级来自新增 `write:jira-work` 和 `write:confluence-content`。`npm test` 44 项通过。

### 9. Phase 5：客户成功（已完成）

已安装时，客户视图和管理报告读取当前用户能看到的服务台队列、Forge SQL 里的 Problem，以及能查到的解决时限。SLA 字段不存在时不显示 0。风险说明是计数规则：超时、高优先级、未分配、仍在调查，或这些都不存在。页面不写概率。假设数量单独列出，并且标明不是已确认根因。产品版本没有来源时显示为没有记录。未安装时两页仍显示标明样例的数据。

Analytics 占位页改为这份管理报告。development 已部署 6.1.0。`npm test` 47 项通过。

### 10. Phase 6：平台扩展（已完成）

客服领域包声明证据来源和三种检索方式。关键字索引用可替换适配器，在已保存的 Problem 上搜索工单、证据和假设。向量索引和图索引写入 Forge Object Store，不建 Forge SQL 表；检索时从对象读回，向量用余弦相似度，图沿已保存的边走一跳。Agent Workspace 可以打开调查并搜索这份记录；搜索不另存一份调查状态，打开后进入问题解决页。未安装时不写入。

development 已部署 6.2.0。清单里的 `objectStore` 模块要等下一次部署才生效，这次部署会升主版本。`npm test` 51 项通过。

### 11. 索引接入与事件智能（已完成，未部署）

向量索引和图索引在调查保存时写入 Forge Object Store，搜索从读回的对象给出关键字、向量、图三组命中。坐席工作台在读回成功前把向量和图标成未接入。事件智能不再是占位页：已安装时用队列工单和 Forge SQL 里的 Problem 做相似聚类、事件与工单、Bug 与事件的关联，并写入 `corpus` 索引；未安装或没有队列权限时显示样例，不写入。关联、重复来源和知识记录都不是已确认根因。队列工单没有客户编号和产品版本，这两项不编造。`npm test` 56 项通过。
