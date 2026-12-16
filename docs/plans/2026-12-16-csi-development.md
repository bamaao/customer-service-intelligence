# Customer Service Intelligence 开发计划

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 在已有 UI Kit 页面上，按 v2 路线把 Customer Service Intelligence 做成可恢复的客服智能应用。

**Architecture:** 页面继续用 Forge UI Kit，不改 Custom UI。现场调查状态在 Forge SQL，由 Node resolver 读写。知识编译也在 Node resolver：从已保存的问题和 Confluence 标题生成 Wiki 页面、BM25、TF-IDF 和链接图，写入 Object Store。Rust 容器仍提供样例读快照，不编译知识，也不是现场调查引擎。容器没有 Forge SQL 接口。

**Tech Stack:** Forge UI Kit、`@forge/react` resolver、Rust、Axum、Forge Container（Preview）、Forge SQL、Forge Object Store。

**参考：** `Customer_Service_Intelligence_v2.0.md` 第 8、18、19 章。页面原型在 `pages/`。Forge 应用目录是 `customer-service-intelligence/`。Axum 服务在并列的 `csi-service/`，不放进应用目录，避免被 `forge deploy` 打包。

---

## 已经写进代码的部分

UI Kit 页面和左侧导航已经接上。已安装时，工作台和工单读 Jira，问题解决读 Forge SQL，知识页编译这些记录。未安装时，工作台、工单、问题、客户仍标明 sample。知识页显示尚未编译，计数为 0，不显示样例条目。页面：

- Service Workspace
- Ticket Intelligence
- Problem Resolution
- Customer 360
- Knowledge Intelligence
- 页面之间的关系

应用已注册，并安装在演示站点 `one-atlas-jjmz.atlassian.net` 的 Jira 和 Confluence 上。`development` 环境当前是 6.2.0，服务 key 是 `csi`。这次改动还没有部署。

`csi-service` 已有 Problem 调查状态。`PRB-00128` 的步骤、证据、假设放在可替换的 `InvestigationStore` 后面，当前实现是进程内 `MemoryStore`。诊断和人工审核只追加任务与审计，假设保持未确认。

页面仍然只调用 resolver。工作台、工单、问题和客户在未安装时仍可能读到容器样例或本地样例。知识页不读 `/v1/knowledge`。

## 约束

- 事实、推断、假设必须分开。诊断和人工审核不能把假设改成已确认根因。
- 长任务拆成可恢复步骤。服务重启后从持久化状态继续，不靠页面内存。
- Forge Functions 保持 Node.js。容器内不使用 `@forge/*` SDK，访问 Forge 存储走 REST。
- 在 Forge 上注册并创建容器仓库之前，不把 `services` 写进 `manifest.yml`。第一次加入会提升应用主版本，而且服务 key 不能自行改名或删除。
- 没有 Jira 站点时，不假装已经接通 JSM。样例数字保持为样例。

## 顺序

### 1. 读模型服务（容器读接口仍是样例快照）

`csi-service/` 已提供 `GET /health` 和五个读接口。JSON 字段与现有页面一致。`cargo test` 9 项通过，包括假设仍为待验证、没有调查步骤的 Problem、未知对象。页面 resolver 仍使用同一份样例，等容器调用接上后再切换。

### 2. 调查状态（容器内是内存样例；现场记录在 Forge SQL）

`GET /v1/problems/{id}/investigation` 返回步骤、证据、假设、任务和审计。`POST /v1/problems/{id}/diagnostics` 与 `POST /v1/problems/{id}/reviews` 只追加任务和审计记录。假设 A 保持 `Under Investigation`，假设 B 保持 `Proposed`，不会写成 `Confirmed`。没有调查快照的 Problem 返回 `no_investigation`，未知 Problem 返回 `unknown_problem`。存储接口是 `InvestigationStore`，默认 `MemoryStore`。`cargo test` 14 项通过。

### 3. Resolver 转发（知识页不再读容器；其余未安装路径仍回退样例）

页面仍然只调用 resolver，不直接请求容器。resolver 通过 `@forge/api` 的 `invokeService('csi', { method: 'GET', path })` 转发 workspace、ticket、problem、customer。知识页不在这条路径上。Forge 报 `INVALID_CONTAINER_SERVICE_ERR` 或 `API_NOT_READY_ERR` 时，上述四个读接口返回同一形状的样例。容器返回的 HTTP 错误不会被样例盖住。`npm test` 10 项通过。

### 4. 注册与容器（development 6.2.0 已部署；其后的代码未部署）

应用名称是 Customer Service Intelligence，个人开发者空间同名。`development` 先以 2.0.0 部署成功，随后才把 `services` 写入清单。镜像 `20261216.1` 是 `linux/amd64`，进程用户 `1000:1000`，`GET /health` 返回 200，标签不是 `latest`。带服务的部署是 3.0.0，并确认了主版本升级。服务 key 与容器 key 都是 `csi`，之后不能自行改名或删除。

### 5. Phase 1：客服智能基础（部分：队列、工单文本观察、关键字检索）

接通授权范围内的 JSM 工单、相似工单和 Confluence 检索。工作台数字改为队列统计，不再用手写样例冒充实时数据。补上权限过滤和基础审计。JSM 工单面板仍用 UI Kit。

演示站点是 `one-atlas-jjmz.atlassian.net`。development 4.0.0 已安装到该站点的 Jira 和 Confluence。已安装时，resolver 用 `asUser()` 读取当前用户能看到的 JSM 队列：未关闭、高优先级、未分配，以及 `"Time to resolution" = breached()` 能查到的 SLA 风险。SLA 字段不存在时不显示这个数字。工单页读取该工单、相似工单和 Confluence 页面；相似结果和页面只作为证据，不写成结论。权限不够时返回 `permission_denied`，不用样例分析顶替。没有安装，或某个读取被显式拒绝时，工作台和工单仍返回标明 `sample` 的样例，并带 `read_workspace` 或 `read_ticket` 审计。JSM 工单面板是 UI Kit 的 `jira:issuePanel`。Confluence 全局页只为了把应用安装到 Confluence，以便检索页面。`npm test` 32 项通过。

### 6. Phase 2：问题解决引擎（部分：SQL 状态和证据缺口；任务不是会执行的调查计划）

Problem、Investigation、Evidence 和任务依赖记在 Forge SQL。容器没有 Forge SQL 的接口，所以读写都在 Node resolver 里；容器继续无状态。已安装时，问题解决页读 SQL。没有记录时返回 `found: false`，不拿样例 PRB-00128 顶替。未安装时仍返回标明 `sample` 的样例，并且不写入。

打开调查、关联工单、记录诊断和提交审核都会写回同一条 Problem。关联工单是幂等的，不重置步骤，也不把假设写成已确认。诊断和审核只追加任务；后一个任务的 `dependsOnTaskId` 指向前一个任务。下一次读取从 SQL 恢复这些任务和工单。Jira 安装和 Confluence 安装各自有一份 SQL，问题解决以 Jira 应用里的记录为准。

表由 `migrationRunner` 创建，并在第一次读写前再跑一遍，不等待每小时的定时触发。development 已部署 5.0.0，主版本升级来自新增 `sql` 模块。`npm test` 38 项通过。

### 7. Phase 3：根因与方案（部分：人工确认；没有 Bitbucket）

假设保存支持证据和反向证据的编号，状态只到 `Proposed` 或 `Under Investigation`。方案必须带验证标准，缺了标准不会写入。验证失败把问题状态留在 `Investigation`，解决验证步骤回到待开始。验证通过也不关闭问题，也不把假设写成已确认。Incident、Bug、PR 只新增证据；重复记录同一来源不会变成根因。

这些记录继续写在 Forge SQL，下一次读取能恢复证据、假设和方案。development 已部署 5.1.0。`npm test` 41 项通过。

### 8. Phase 4：受控动作与知识回写（部分：审批和草稿；编译见第 13 节）

JSM 备注、Bug 关联和状态变更先进入待审批，批准后才以当前用户身份写一次 Jira。Confluence 草稿可以直接创建，并生成一条待编译的知识记录。知识要先提交审核，发布本身是高风险动作，批准后才变成已发布。客户回复即使批准也不会向客户发送通知。拒绝或失败都不写成已完成。同一个幂等键不会产生第二次写入。这些动作不把假设改成已确认，问题在执行后回到调查。

development 已部署 6.0.0。主版本升级来自新增 `write:jira-work` 和 `write:confluence-content`。`npm test` 44 项通过。

### 9. Phase 5：客户成功（部分：队列计数和报告人；没有预测）

已安装时，客户视图和管理报告读取当前用户能看到的服务台队列、Forge SQL 里的 Problem，以及能查到的解决时限。SLA 字段不存在时不显示 0。风险说明是计数规则：超时、高优先级、未分配、仍在调查，或这些都不存在。页面不写概率。假设数量单独列出，并且标明不是已确认根因。产品版本没有来源时显示为没有记录。未安装时两页仍显示标明样例的数据。

Analytics 占位页改为这份管理报告。development 已部署 6.1.0。`npm test` 47 项通过。

### 10. Phase 6：平台扩展（部分：词哈希和字符串包含；工作台不是 Agent）

客服领域包声明证据来源和三种检索方式。关键字索引用可替换适配器，在已保存的 Problem 上搜索工单、证据和假设。词哈希和图写入 Forge Object Store，不建 Forge SQL 表。词哈希把词映射到 64 维后算余弦，不是神经网络嵌入。图的边来自字符串包含，沿已保存的边走一跳，不是 Wiki 双向链接。Agent Workspace 是打开调查和搜索的表单，不是会执行任务的 Agent。未安装时不写入。

development 已部署 6.2.0。清单里的 `objectStore` 模块要等下一次部署才生效，这次部署会升主版本。`npm test` 51 项通过。

### 11. 索引接入与事件智能（代码已写，未部署；向量是词哈希，不是语义嵌入）

向量索引和图索引在调查保存时写入 Forge Object Store，搜索从读回的对象给出关键字、向量、图三组命中。坐席工作台在读回成功前把向量和图标成未接入。事件智能不再是占位页：已安装时用队列工单和 Forge SQL 里的 Problem 做相似聚类、事件与工单、Bug 与事件的关联，并写入 `corpus` 索引；未安装或没有队列权限时显示样例，不写入。关联、重复来源和知识记录都不是已确认根因。队列工单没有客户编号和产品版本，这两项不编造。`npm test` 56 项通过。

### 12. 规格缺口收口（部分代码已写，未部署；当时没有知识编译）

对照 v2 验收，补上可以在现有应用里诚实落地的部分。计划在 `docs/plans/2026-12-16-csi-gap-closure.md`。`npm test` 65 项通过。没有部署。

- 工单摘要和描述提取症状、版本、HTTP 错误码和环境。观察标明来自原文，不写结论。
- 调查保存证据缺口和关系。关系只有 reported_as、correlation、references。
- 证据可带采集时间、定位和 acting_user。
- 验证通过后，确认人可以确认假设。诊断和审核仍然不能确认。确认后问题不关闭。
- 创建 Bug 先查重。有相似 Bug 则不创建。批准后创建一次，新 Bug 只作为证据。
- 队列工单带有报告人时，客户页按报告人分开，不继承整队列的 SLA 计数。没有报告人时仍显示整队列。
- 清单增加 `avi:jira:created:issue`，用 `PRB-{issueKey}` 打开调查。重复事件不重复关联同一工单。

### 13. 知识编译（代码已写，未部署）

知识页不再读取容器或样例快照。已安装且队列可读时，resolver 读取 Forge SQL 里的问题全文，并在有 Confluence 权限时附上页面标题。`compileCorpus` 写出 `sources/`、`entities/`、`syntheses/` 页面和双向 `[[links]]`。已确认假设只出现在综合页的已确认一节，并带确认人和依据。未经确认的假设留在未经确认一节。检索是 Okapi BM25 与 TF-IDF 的倒数排名融合，链接展开最多两跳。`engine.denseEmbedder` 固定为 false。没有调查记录时计数为 0，流水线标成没有运行。编译结果写入对象存储键 `csi-wiki-corpus`。容器 `GET /v1/knowledge` 也改为 0 条和 “not built in this container”，避免源码继续返回 2486。

这一步没有模型蒸馏，没有神经网络页面嵌入，没有按用户做权限过滤的索引。Confluence 只使用搜索返回的标题，不编造正文。

### 14. 接下来逐项做，做完再改状态

下面这些还没有做。做完一项再改对应标题，不把缩小后的切片写成规格里的能力名。

1. 写时蒸馏。有可用模型接口后，用模型把原文整理成综合页，并保留来源引用。在此之前综合页继续由规则从证据和假设生成。
2. 页面嵌入。接入真正的嵌入模型后，把稠密向量标成 dense，并与 BM25、链接图一起检索。在此之前不把词哈希叫成语义向量。
3. 可执行的调查。现有缺口是清单。下一步是按缺口发起检索，并把命中交给人决定是否记为证据。不自动确认假设。
4. Bitbucket。当前清单没有代码托管读取权限。接上真实拉取请求之前，不显示代码变更。人工录入的 pull request 证据保持为证据。
5. 客户组织。队列只有报告人时按报告人分。没有组织字段就不编造客户公司。
6. SLA。继续只显示 `breached()` 计数。不写预测概率。
7. Agent。工作台保持为表单。要做成 Agent，需要可恢复的任务执行和人工批准，而不是再加一个搜索框。
8. 部署。上述代码都还没有部署到 `one-atlas-jjmz.atlassian.net`。
