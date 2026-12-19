# Customer Service Intelligence 开发计划

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 在已有 UI Kit 页面上，按 v2 路线把 Customer Service Intelligence 做成可恢复的客服智能应用。

**Architecture:** 页面继续用 Forge UI Kit，不改 Custom UI。现场调查状态在 Forge SQL，由 Node resolver 读写。知识编译也在 Node resolver：从已保存的问题和 Confluence 标题生成 Wiki 页面，稠密向量写入 Vectorize，关键词和链接写入 Forge SQL，原文写入 Object Store。没有安装或没有队列权限时，页面返回空结果，不填示例工单。Rust 容器不编译知识，默认进程也不提供示例快照。容器没有 Forge SQL 接口。

**Tech Stack:** Forge UI Kit、`@forge/react` resolver、Rust、Axum、Forge Container（Preview）、Forge SQL、Forge Object Store。

**参考：** `Customer_Service_Intelligence_v2.0.md` 第 8、18、19 章。页面原型在 `pages/`。Forge 应用目录是 `customer-service-intelligence/`。Axum 服务在并列的 `csi-service/`，不放进应用目录，避免被 `forge deploy` 打包。

---

## 已经写进代码的部分

UI Kit 页面和左侧导航已经接上。已安装时，工作台和工单读 Jira，问题解决读 Forge SQL，知识页编译这些记录。未安装或没有队列权限时，这些页面说明没有站点数据，不显示示例工单、客户或指标。知识页显示尚未编译，计数为 0。页面：

- Service Workspace
- Ticket Intelligence
- Problem Resolution
- Customer 360
- Knowledge Intelligence

这五个页面按一条流程衔接：工作台打开工单，工单进入该工单的调查，调查再打开该客户和知识沉淀。没有单独的关系页。

应用已注册，并安装在演示站点 `one-atlas-jjmz.atlassian.net` 的 Jira 和 Confluence 上。`development` 环境当前是 8.5.0，服务 key 是 `csi`。8.5.0 已部署。8.5.0 只解开 Object Store 客户端的包装导出，主版本仍是 8，来自新增 `write:servicedesk-request`。Cloudflare 账号和令牌已写入 development 变量。稠密最近邻走 Vectorize，关键词走 `wiki_postings`，链接走 `wiki_links`。要在知识页再编译一次，这三路索引才会写入。

`csi-service` 的调查状态放在可替换的 `InvestigationStore` 后面。默认进程是空的 `MemoryStore`，不预置问题。诊断和人工审核只追加任务与审计，假设保持未确认。页面不调用这些接口。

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

做完一项再改对应标题，不把缩小后的切片写成规格里的能力名。

1. 写时蒸馏（已接入）。`compileCorpus` 在收到模型的 `complete` 之后，用返回文本写综合页。文本必须包含来源定位和每条证据编号，否则丢弃并改用规则。没有传入模型时，综合页仍由规则从证据和假设生成。应用入口当前没有配置外部模型，已安装编译因此仍走规则。
2. 页面嵌入（已接入）。`kind === 'dense'` 的嵌入函数会把页面向量标成 dense，检索把该向量、BM25 和链接图做倒数排名融合。`term-hash` 词哈希仍写入对象存储并标成 term-hash，不标成 dense。应用入口在设置了 Cloudflare 或 Gemini 变量后才会请求嵌入；没设置时检索不含 dense。
3. 可执行的调查（已接入）。打开的证据缺口可以发起检索。Bug 缺口查 Jira Bug，未关联工单的缺口查相似工单，知识、证据和反向证据缺口查已编译 Wiki。命中先记为 pending，人接受后才写成证据或关联工单，拒绝则不写入。假设不会因此变成已确认。拉取请求命中不会进入这份待决定列表。
4. Bitbucket（未接读取）。清单没有 Bitbucket 或代码仓库读取权限，工单视图会去掉代码变更条目。样例里的 “Code change / PR-188” 不会显示。人工录入的 pull request 证据仍然只是证据，不会变成根因。接上真实拉取请求之前不新增代码托管权限。
5. 客户组织（已接入）。队列工单带有组织字段时按组织分，名称只用该字段。没有组织字段时，有报告人则按报告人分，否则返回 `no_organization`，不编造客户公司。
6. SLA（保持计数）。已安装的工作台、客户和管理报告只使用 `"Time to resolution" = breached()` 的计数。字段不存在时不显示 0。页面不写预测概率。
7. Agent（已接入）。坐席工作台对已保存问题的未填证据缺口执行一轮检索，并把命中停在待批准。批准后才记为证据或关联工单，拒绝则不写入。再次执行会读回同一次待批准，不重新检索，也不确认假设。运行和步骤写入 Forge SQL，服务重启后可以继续。
8. 部署。上述代码都还没有部署到 `one-atlas-jjmz.atlassian.net`。

### 15. 知识流水线触发和源文档（代码已写，未部署）

计划在 `docs/plans/2026-12-17-knowledge-pipeline.md`。打开知识页和搜索只读上次编译结果。立即编译会拉取队列工单描述、Confluence 页面正文、已保存调查、上传文本和已记录的拉取请求。每小时定时编译只刷新后三类，并保留上次拉到的 Jira / Confluence 原文。不能搜索 Confluence 的账号看不到 Confluence 页面；Jira 原文会按当前用户能搜到的工单号再滤一次。主张分成已记录、已确认和未确认，已记录和未确认都不是已验证事实。链接图和 BM25、TF-IDF 一起融合。没有嵌入模型时不写入稠密向量。没有新增 Bitbucket 权限。清单增加 `read:confluence-content.all` 和每小时的 `knowledge-compile`，下次部署需要管理员重新同意。

嵌入优先用 Cloudflare `@cf/baai/bge-m3`（`CLOUDFLARE_ACCOUNT_ID` 和 `CLOUDFLARE_API_TOKEN`）。两者都没有时才用 `gemini-embedding-2`（`GEMINI_API_KEY`）。页面和查询的向量模型不一致时，这次检索不用稠密向量。清单增加对 `api.cloudflare.com` 和 `generativelanguage.googleapis.com` 的出站访问。`npm test` 89 项通过。development 7.0.0 已部署，站点安装已升到主版本 7。

### 16. Ingest、Query、Lint（代码已写，未部署）

计划在 `docs/plans/2026-12-17-wiki-agent.md`。对话模型是 Cloudflare `@cf/meta/llama-3.3-70b-instruct-fp8-fast`，复用上面的 Cloudflare 变量，不新增出站主机，也不接 Gemini 对话模型。没有变量时三条环都不发请求。

Ingest 按 LLM Wiki 的写时编译来做：每一篇有变化的原文整份交给模型，并附上检索到的相关词条全文，不再截成 4 篇、每篇 1200 字。原文页仍保存全文。综合、实体和主张必须带原文定位；主张保持已记录。Query 仍是有界检索：最多 3 步，可扩展链接或回看原文，回答里的每处来源都必须在本次读到的定位里。写入综合页要单独接受。Lint 每次编译都检查断链、孤立页和失效原文；语义发现只保存，不改词条，也不确认假设。`npm test` 126 项通过。这版还没有部署。

### 17. PRE 流程（代码已写，未部署）

计划在 `docs/plans/2026-12-17-pre-flow.md`。一条调查从工单原文走到待编译知识草稿：观察只来自原文，组织等上下文只接受实际传入的字段，缺失的版本或环境要人补充。补充缺口不能检索。Bug 命中先待决定。内部备注要批准，并且只写一次。验证失败或通过都不确认假设。审核也不能确认。人工确认后写一条待编译草稿，正文带确认人、依据和证据编号。问题保持调查中。不读代码仓库，不向客户发通知。`npm test` 101 项通过。这次不部署。

### 18. 代码变更、部署记录与客户通知（代码已写，未部署）

计划在 `docs/plans/2026-12-17-pre-sources.md`。Forge 不能读 Jira 内部的开发面板。拉取请求、提交和部署改走 Bitbucket：最多 2 个工作区、每个工作区最近 5 个仓库、每类最多 5 条。部署必须对上工单号，或对上这次已经匹配到的提交。没有权限时结果为空。命中先待决定，接受后只是证据。批准后的客户回复发表一条公开评论，由服务台按“公开评论已添加”通知客户。应用只记下评论编号。清单增加 Bitbucket 读取权限和 `write:servicedesk-request`，Bitbucket 不是必需安装。下次部署要管理员重新同意，这次不部署。`npm test` 105 项通过。

### 19. Wiki 缺口收口（代码已写，未部署）

计划在 `docs/plans/2026-12-17-wiki-rag-closure.md`。未变化的原文不再重复调用 Ingest 和嵌入。语料里有 `wiki/index` 和只追加的 `wiki/log`。概念标注写成 `concepts/` 页。稠密向量按 H2 另存，命中可以带章节。派生页保存来源访问条目；Jira、Confluence 或仓库拉取里任一受限来源当前不可见，这页就不返回，目录和日志也不列出它。正文变化时旧正文进入已取代，再次被取代则归档。过期原文重新出现时当前页改为已复验。融合之后有独立重排。监控、日志和外部资料只接受页面提交的文本，不连接外部系统。手动编译对最多 3 个工单号调用已有的 Bitbucket `changes()`。`npm test` 111 项通过。这次不部署。

### 20. 外接稠密向量索引（代码已写，未部署）

稠密最近邻改走 Cloudflare Vectorize，索引名 `csi-wiki`，1024 维，余弦。编译时把 bge-m3 向量写入该索引，词条只留向量编号；查询向索引取最多 50 条，再丢掉当前用户看不见的词条。没有 Vectorize 客户端时，仍把向量留在语料里做内存余弦。Gemini 768 维不进这个索引。令牌需要 `Vectorize Write`。清单没有新的出站主机。Bitbucket 的工作区权限不能和 Jira、Confluence 的站点权限放在同一个应用里，这三项读取权限已从清单去掉，没有权限时代码变更结果仍为空。`npm test` 116 项通过。development 8.0.0 已部署，并升级安装到 `one-atlas-jjmz.atlassian.net` 的 Jira。主版本来自新增 `write:servicedesk-request`。

### 21. 倒排表与链接表

关键词索引写入 Forge SQL 的 `wiki_postings`，文档长度在 `wiki_documents`，链接和上下文片段在 `wiki_links`。编译替换这三张表。搜索按查询词读取倒排，再沿出链加权；图扩展可读出链、入链和最多两跳。零入度页面由 `wiki_documents` 对 `wiki_links` 的差集得到。稠密向量仍走 Vectorize。没有 SQL 索引时，BM25 和链接仍在内存里现算。编译同时把 `knowledge-base/SCHEMA.md`、`knowledge-base/wiki/lint_report.md`、原文和词条 Markdown 写入 Forge Object Store。`npm test` 121 项通过。

### 22. PRE 知识闭环（development 8.5.0 已在站点走了一段，闭环未完成）

计划在 `docs/plans/2026-12-17-pre-knowledge-loop.md`。调查的知识缺口检索已编译 Wiki。待编译草稿不进索引。批准发布并保存后，按已保存调查做一次非实时编译，正文写成来源页，定位是 `问题编号:知识编号`。索引写入失败时草稿退回待审核。带正文的已发布知识出现后，人才能关闭问题。确认和审核仍不关闭。闭环代码部署前 `npm test` 120 项通过。Object Store 包装导出的修复另有 2 项测试通过，全量套件没有在这次修复后再跑。

development 8.4.0 先部署了闭环代码。站点上打开调查时，`@forge/object-store` 的动态导入没有直接给出 `createUploadUrl`，8.5.0 改为从包装导出里取出客户端。安装仍是主版本 8。

2026-12-18 在 `one-atlas-jjmz.atlassian.net` 的 `ITS-6263` 上打开了 `PRB-ITS-6263`，状态仍是调查中。已记下工单观察、由人补充的「工单原文未写版本」、事件证据 `EV-0001`、一条待验证假设、一条未开始的方案，并批准了 `ACT-0001`。这条 JSM 备注已写到工单评论 `84900`（2026-12-18T05:04:17.811Z），正文只说明这是 development 试跑，没有验证结果，也没有确认根因。知识页「立即编译」在 25 秒函数时限处超时，知识检索和已知 Bug 检索都没有命中。没有把验证标成通过，没有确认根因，没有发布知识，也没有关闭问题。
