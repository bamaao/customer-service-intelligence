# Customer Service Intelligence

## 客服与客户成功智能系统

**Product Requirements & System Architecture Specification**  
**版本：v2.0**  
**状态：总体产品方案**  
**目标平台：Atlassian Forge**  
**核心业务引擎：Problem Resolution Engine（PRE）**

---

## 文档说明

本文档定义 Customer Service Intelligence 的产品定位、业务需求、功能架构、核心业务流程、系统架构、数据模型、集成方式、安全机制、部署方案和演进路线。

本版本在原产品方案基础上，将 **Problem Resolution Engine（PRE，业务问题解决引擎）** 纳入整体产品架构，并将其明确为核心业务子系统。

本文档区分三个层次：

- **产品能力**：产品要解决什么业务问题，向用户提供什么价值。
- **子系统职责**：各模块负责什么，不负责什么，以及如何协作。
- **技术设计方向**：推荐的架构和实现机制。具体 Forge API、配额、模块能力和版本限制，应在详细设计和开发阶段依据 Atlassian 最新文档验证。

本文档不是各子系统的完整 SRS。PRE、Hybrid Wiki-RAG、Atlassian Integration、Agent Runtime & Orchestration 等仍需独立技术规范和详细需求规格。

---

# 1. 产品概述

## 1.1 产品名称

**Customer Service Intelligence（CSI）—— 客服与客户成功智能系统**

## 1.2 产品定位

Customer Service Intelligence 是一个基于 Atlassian 生态构建的企业级客服与客户成功智能应用。

系统以 Jira Service Management（JSM）客户工单为业务入口，整合 Jira、Confluence、Bitbucket 及其他企业数据源，通过 Hybrid Wiki-RAG、Problem Resolution Engine 和 AI Agent 能力，帮助客服、技术支持、开发和客户成功团队理解客户问题、发现关联故障、定位可能根因、制定解决方案、验证处理结果，并推动业务系统完成后续操作。

产品不只是工单分类工具、知识库问答工具或客服聊天机器人，而是一个以客户问题为中心的 **Problem-to-Resolution Intelligence System**。

## 1.3 核心价值主张

> 让客服不只是处理工单，而是理解问题、定位原因并推动解决。

系统围绕客户问题建立统一上下文和证据链，将原本分散在工单、Bug、Incident、代码变更、知识文档和客户记录中的信息组织起来，形成可追溯的问题调查与解决过程。

## 1.4 核心产品能力

1. **Ticket Intelligence**：理解工单内容，提取症状、分类、优先级和处理建议。
2. **Root Cause Analysis**：基于多源证据形成、比较和验证候选根因。
3. **Knowledge Recommendation**：根据问题上下文推荐相关知识、处理步骤和解决方案。
4. **Incident Correlation**：关联相似工单、历史 Incident、Bug 和相关变更。
5. **Customer Impact Analysis**：分析受影响客户、产品、版本、服务和业务范围。
6. **SLA Risk Prediction**：评估工单 SLA 违约风险并提供预警。
7. **Problem Resolution Orchestration**：通过 PRE 动态组织调查任务、证据收集、分析、验证和业务执行。

其中前六项是面向业务用户的智能能力；第七项是将这些能力组织成端到端问题解决流程的核心业务机制。

## 1.5 产品设计原则

- **Problem-centric**：围绕问题组织数据、分析和工作流，而不是仅围绕单张工单。
- **Evidence-driven**：结论必须能够追溯到证据；关联不等于因果。
- **Dynamic investigation**：调查计划根据新证据动态调整，不强制执行固定 Agent 流水线。
- **Human-governed**：高影响业务操作、客户沟通和正式知识发布受权限及审批策略控制。
- **Source-permission-aware**：尊重 Jira、JSM、Confluence、Bitbucket 等源系统的访问权限。
- **Auditable and recoverable**：调查状态、证据、假设、决策和外部操作可追溯、可恢复。
- **Atlassian-native**：优先利用 Forge 和 Atlassian 官方支持的扩展能力。
- **Extensible**：通过 Connector、Domain Pack 和可插拔检索组件扩展数据源与业务领域。

---

# 2. 产品目标与范围

## 2.1 产品目标

### G1：提高工单理解和分流效率

自动提取客户问题的症状、产品、版本、环境、错误信息、紧急程度和客户影响，辅助分类、优先级判断和分派。

### G2：缩短问题调查时间

跨工单、Incident、Bug、PR、Commit、知识文档和客户上下文进行动态检索与关联，减少人工查找信息的成本。

### G3：提高根因分析质量

基于证据建立多个候选根因，记录支持证据、反对证据、证据缺口和置信程度，避免把模型推断直接当作事实。

### G4：推动问题解决闭环

从问题调查延伸到解决方案规划、人工审批、外部系统操作、效果验证和知识反馈。

### G5：改善客户体验和客户成功

识别客户影响范围、重复故障、长期未解决问题和潜在 SLA 风险，为客服及客户成功团队提供决策支持。

### G6：沉淀可复用的组织知识

将已验证的问题、根因、解决步骤和结果转化为经过审核的知识资产。

## 2.2 目标用户

| 用户角色 | 主要诉求 | 主要功能 |
| --- | --- | --- |
| Customer Support Agent | 快速理解和处理工单 | Ticket Intelligence、Knowledge Recommendation |
| Technical Support Engineer | 调查复杂技术问题 | PRE、RCA、Evidence Explorer |
| Support Lead | 管理队列、SLA 和升级 | SLA Risk、Incident Correlation |
| Incident Manager | 管理跨客户故障 | Incident Intelligence、Customer Impact |
| Developer / Engineering | 定位 Bug 和相关变更 | Jira / Bitbucket Correlation、RCA |
| Customer Success Manager | 了解客户健康和问题趋势 | Customer 360、Customer Impact |
| Knowledge Manager | 管理知识质量和生命周期 | Knowledge Intelligence |
| Administrator | 管理集成、权限和策略 | Admin Console、Audit & Governance |

## 2.3 产品范围

### In Scope

- JSM 工单理解、分类、摘要和风险分析。
- 相似工单、Bug、Incident、PR、Commit 和知识文档关联。
- 客户、产品、版本、服务和组件上下文构建。
- Hybrid Wiki-RAG 知识检索与证据管理。
- PRE 动态问题调查和状态管理。
- 候选根因分析、解决方案规划和结果验证。
- Jira/JSM/Confluence 中受控的业务操作。
- 客户影响分析和 SLA 风险识别。
- 处理结果反馈与知识沉淀。
- 审计、权限过滤和人工审批。

### Out of Scope（初始阶段）

- 取代 JSM 原生工单管理和 SLA 引擎。
- 未经授权自动修改生产环境或直接执行生产修复。
- 将模型生成的推断自动认定为已确认根因。
- 绕过源系统权限构建全员可见的知识索引。
- 在没有数据和评估基础时承诺高准确率的 SLA 预测。
- 完全自主地向客户发送高风险或未经审核的技术结论。
- 将 PRE 定义为通用企业级问题解决平台；通用化属于后续产品演进方向。

---

# 3. 产品总体功能架构

## 3.1 功能架构

```mermaid
flowchart TB
    CSI["Customer Service Intelligence"]

    CSI --> SW["Service Workspace"]
    CSI --> CI["Customer Intelligence"]
    CSI --> TI["Ticket Intelligence"]
    CSI --> II["Incident Intelligence"]
    CSI --> KI["Knowledge Intelligence"]
    CSI --> AN["Analytics & Reports"]
    CSI --> AW["Agent Workspace"]
    CSI --> PRE["Problem Resolution Engine"]

    PRE --> PU["Problem Understanding"]
    PRE --> CB["Context Builder"]
    PRE --> ER["Evidence Retrieval"]
    PRE --> PC["Problem Correlation"]
    PRE --> RCA["Root Cause Analysis"]
    PRE --> SP["Solution Planning"]
    PRE --> RV["Resolution Validation"]
    PRE --> WE["Workflow Execution"]
    PRE --> KF["Knowledge Feedback"]

    ER --> RAG["Hybrid Wiki-RAG"]
    PC --> GRAPH["Entity & Evidence Graph"]
    RCA --> GRAPH
    KF --> KI

    PRE --> ATL["Atlassian Integration"]
    ATL --> JSM["Jira Service Management"]
    ATL --> JIRA["Jira"]
    ATL --> CONF["Confluence"]
    ATL --> BB["Bitbucket"]
```

## 3.2 功能模块说明

### 3.2.1 Service Workspace

提供客服和技术支持人员的统一工作入口。

主要能力：

- 工单队列和筛选。
- 工单详情与智能分析面板。
- 当前问题调查进度。
- 证据和关联实体展示。
- 候选根因和解决建议。
- 审批和业务操作入口。
- 客户影响及 SLA 风险提示。

### 3.2.2 Customer Intelligence

围绕客户建立统一业务上下文。

主要能力：

- Customer 360。
- 客户组织和联系人关联。
- 客户订阅、产品、服务和版本信息。
- 客户工单历史。
- 客户 Incident 影响记录。
- 客户问题趋势。
- 客户影响等级和业务重要性。

客户数据的来源和可用范围取决于已授权的数据连接及源系统权限。

### 3.2.3 Ticket Intelligence

对 JSM 工单进行结构化理解。

主要能力：

- 工单摘要。
- 意图和问题类型识别。
- 症状、错误码、产品、版本和环境提取。
- 优先级建议。
- 工单分类与路由建议。
- 相似历史工单检索。
- 知识推荐。
- SLA 风险特征提取。

Ticket Intelligence 负责单个工单层面的理解和辅助决策；跨工单的问题调查和解决流程由 PRE 负责。

### 3.2.4 Incident Intelligence

分析多个工单和技术事件之间的关系。

主要能力：

- 相似工单聚类。
- Incident 与工单关联。
- Bug 与 Incident 关联。
- 产品组件和版本关联。
- 受影响客户识别。
- 重复问题识别。
- Incident 时间线。
- 历史故障与修复记录检索。

Incident Intelligence 提供关联分析能力，不独立承担完整的问题解决状态管理。

### 3.2.5 Knowledge Intelligence

负责知识资产的接入、编译、质量管理和生命周期。

主要能力：

- Confluence 页面和其他授权资料接入。
- 文档解析与结构化。
- 实体和 Claim 提取。
- Evidence 建立与溯源。
- 知识质量评估。
- 过期知识识别。
- 知识草稿生成。
- 人工审核和发布。
- 处理结果反馈。

### 3.2.6 Analytics & Reports

提供客服运营和问题趋势分析。

主要能力：

- 工单量、类型和趋势。
- 首次响应和解决时间分析。
- SLA 风险和违约情况。
- 重复问题和高频故障。
- 客户影响统计。
- 根因类别分布。
- 知识使用和解决方案有效性分析。

### 3.2.7 Agent Workspace

提供面向客服和技术支持人员的自然语言交互入口。

主要能力：

- 查询客户和工单上下文。
- 发起问题调查。
- 查看调查进度和证据。
- 追问候选根因。
- 请求生成解决方案。
- 请求创建 Bug 或知识草稿。
- 审批待执行操作。

Rovo 可作为 Atlassian 生态中的 Agent 交互入口。Rovo 与 PRE 的具体集成方式必须以当前可用的官方 Agent、Action 和 Forge 扩展接口为准，不应假定 Rovo 是可任意调用的通用模型 API。

---

# 4. Problem Resolution Engine（核心业务引擎）

## 4.1 定位

**Problem Resolution Engine（PRE）是 Customer Service Intelligence 的核心业务子系统，负责将客户工单转化为有状态、可追溯、可恢复的问题调查与解决过程。**

PRE 从 JSM Ticket 或其他授权问题入口启动，动态组织问题理解、上下文构建、证据收集、问题关联、根因分析、解决方案规划、结果验证和业务工作流执行。

PRE 不等同于单个 Agent，也不等同于固定工作流。它是由持久化业务状态、动态任务规划、能力调用、策略控制和审计机制构成的业务协调系统。

## 4.2 核心职责

1. 创建和维护 Problem。
2. 解析问题描述并形成结构化症状。
3. 构建客户、产品、版本、服务和历史上下文。
4. 根据证据缺口动态规划调查任务。
5. 调用检索、关联、分析和外部系统 Connector。
6. 维护 Evidence、Hypothesis 和 Relationship。
7. 组织候选根因比较与验证。
8. 形成解决方案和执行计划。
9. 根据授权策略执行或请求审批业务操作。
10. 验证解决结果并维护问题生命周期。
11. 将经过确认的结果反馈给知识系统。

## 4.3 内部模块

| 模块 | 职责 | 主要输入 | 主要输出 |
| --- | --- | --- | --- |
| Problem Understanding | 理解问题和提取症状 | JSM Ticket、用户补充 | Problem、Symptom |
| Context Builder | 汇总业务上下文 | Customer、Product、Ticket | Problem Context |
| Investigation Planner | 规划和调整调查任务 | Problem、Evidence Gap | Investigation Plan |
| Evidence Retrieval | 检索知识和证据 | Query、Context、Permission | Evidence |
| Problem Correlation | 识别实体关联 | Entities、Evidence | Relationships |
| Root Cause Analyzer | 建立和比较候选根因 | Evidence、Relationships | Hypotheses |
| Solution Planner | 制定解决方案 | Hypotheses、Constraints | Resolution Plan |
| Resolution Validator | 验证解决效果 | Plan、Test、Monitoring、Customer Feedback | Validation |
| Workflow Executor | 执行业务操作 | Approved Action | Action Result |
| Knowledge Feedback | 沉淀已验证结果 | Resolution、Validation | Knowledge Draft / Update |
| State & Audit Manager | 状态、事件和审计管理 | 全部业务活动 | State、Audit Events |

## 4.4 动态调查机制

PRE 不应采用固定的“Agent A → Agent B → Agent C”流水线。它应采用 **Evidence-driven Dynamic Investigation**。

基本循环：

```mermaid
flowchart TD
    A["Receive Problem"] --> B["Understand Problem"]
    B --> C["Build Context"]
    C --> D["Assess Current Evidence"]
    D --> E{"Evidence Sufficient?"}
    E -->|No| F["Identify Evidence Gaps"]
    F --> G["Plan Investigation Tasks"]
    G --> H["Execute Tasks in Parallel or Sequence"]
    H --> I["Validate and Normalize Results"]
    I --> J["Update Problem State and Evidence Graph"]
    J --> D
    E -->|Yes| K["Generate Root Cause Hypotheses"]
    K --> L["Compare Supporting and Contradicting Evidence"]
    L --> M{"Need More Investigation?"}
    M -->|Yes| F
    M -->|No| N["Create Resolution Plan"]
    N --> O["Approval and Execution"]
    O --> P["Validate Outcome"]
    P --> Q{"Resolved?"}
    Q -->|No| F
    Q -->|Yes| R["Close or Monitor Problem"]
    R --> S["Knowledge Feedback"]
```

### 4.4.1 调查任务规划

每轮调查根据以下信息产生任务：

- 当前 Problem 描述。
- 已知 Symptom。
- 已有 Entity 和 Relationship。
- 已收集 Evidence。
- 当前 Hypotheses。
- 证据缺口（Evidence Gaps）。
- 任务优先级、成本和可用权限。
- 最大调查深度、并发数和时间预算。

任务类型可包括：

- 搜索相似工单。
- 查询关联 Bug。
- 查找历史 Incident。
- 检索 Confluence Runbook。
- 查找相关 PR 和 Commit。
- 查询产品版本和组件信息。
- 查询部署或变更记录（前提是已接入相应数据源）。
- 请求用户补充日志或复现步骤。
- 请求工程团队验证假设。

### 4.4.2 任务执行策略

- 支持并行执行互不依赖的检索任务。
- 支持依赖任务，例如先找到 Bug 再查找关联 PR。
- 支持条件分支，例如发现已有 Incident 时优先调查该 Incident。
- 支持任务超时、重试、取消和人工接管。
- 支持结果去重和来源校验。
- 支持根据新证据重新规划。
- 对高成本或高风险操作设置预算和审批。

### 4.4.3 调查停止条件

调查不能无限循环。应由策略控制：

- 已达到最低证据要求。
- 主要假设已有足够验证结果。
- 无法继续获取关键证据。
- 达到时间、成本或任务数量上限。
- 需要人工提供额外信息。
- 需要具有相应权限的人员执行操作。
- 问题已解决或已被合并到已有 Problem。

停止调查不等于问题已经解决。系统必须明确区分“调查结束”“等待人工”“解决方案已执行”和“问题已验证解决”。

## 4.5 Problem、Evidence 与 Hypothesis 的区分

### Problem

表示需要被调查和解决的业务问题。一个 Problem 可以关联多个 JSM Ticket、Bug、Incident 和客户。

### Symptom

表示客户或系统观察到的现象，例如 API Timeout、HTTP 5xx、订单提交失败。

### Evidence

表示可追溯的事实或观测记录。每条 Evidence 至少应包含：

- Evidence ID。
- Evidence Type。
- Source System。
- Source Object ID。
- Source URL 或可定位信息。
- 原始内容摘要或结构化值。
- 时间戳。
- 采集时间。
- 来源权限上下文。
- 可信度或验证状态。
- 与 Problem、Hypothesis 的关系。

### Hypothesis

表示候选根因或解释，不是事实。至少应包含：

- Hypothesis ID。
- 描述。
- 影响范围。
- 支持证据。
- 反对证据。
- 未解决的证据缺口。
- 推理依据。
- 置信程度及其解释。
- 状态：Proposed、Under Investigation、Supported、Rejected、Confirmed。

**Confirmed Root Cause 必须有明确验证依据和确认主体，不能仅由模型置信度决定。**

## 4.6 问题关联与因果分析

PRE 必须区分：

- Similarity：症状或内容相似。
- Correlation：两个实体存在统计或时间上的关联。
- Dependency：业务或技术依赖关系。
- Affected By：某实体可能受到另一实体影响。
- Caused By：已经有足够依据确认的因果关系。
- Fixed By：某个变更被验证为修复措施。

实体关联可以作为调查线索，但不能自动升级为因果结论。

## 4.7 解决方案规划与验证

解决方案计划可以包含：

- 建议措施。
- 目标系统或组件。
- 前置条件。
- 操作步骤。
- 风险和回滚方案。
- 执行角色。
- 审批要求。
- 验证标准。
- 预期结果。

验证方式根据问题类型选择：

- 自动化测试结果。
- 监控指标和错误率。
- 日志或追踪数据。
- 客户确认。
- 支持团队确认。
- Incident 状态。
- 相关工单复发情况。

验证结果至少分为：

- Not Started。
- In Progress。
- Passed。
- Failed。
- Inconclusive。
- Requires Human Review。

系统应支持验证失败后重新调查，而不是直接关闭 Problem。

## 4.8 业务操作执行

Workflow Executor 负责将批准的业务动作提交到外部系统。

Typical operations:

| 操作 | 默认策略建议 |
| --- | --- |
| 搜索工单、Bug、Incident | 自动读取，受源权限约束 |
| 生成关联建议 | 自动生成，展示依据 |
| 关联已有 Bug | 按租户策略自动或人工确认 |
| 创建新 Bug | 检查重复项后创建；可要求人工确认 |
| 更新 JSM 内部备注 | 依权限和策略执行 |
| 修改工单状态或优先级 | 受控执行 |
| 向客户发送回复 | 默认人工确认 |
| 创建 Confluence 知识草稿 | 可自动创建 Draft |
| 发布正式知识 | 必须满足审核策略 |
| 修改生产系统 | 不属于默认自动执行范围，必须由外部授权流程控制 |

执行器必须支持幂等键、重复操作检测、执行结果记录和失败恢复。

---

# 5. 核心业务流程

## 5.1 典型场景

客户提交工单：

> 升级到 3.2.1 版本后，部分 API 请求出现超时，导致订单提交失败。

## 5.2 端到端流程

### 阶段 1：工单接入与问题创建

1. JSM 创建 Ticket。
2. Forge 事件或受支持的触发机制通知应用。
3. 系统读取当前授权范围内的工单数据。
4. Ticket Intelligence 提取症状、产品、版本、环境和错误信息。
5. PRE 创建 Problem，关联原始 Ticket。

### 阶段 2：上下文构建

PRE 汇总：

- 客户组织和服务等级。
- 产品和版本。
- 受影响服务或组件。
- 当前及历史工单。
- 已知 Bug 和 Incident。
- 可访问的知识文档。

若缺少关键字段，PRE 可以生成补充信息请求，而不是自行假设。

### 阶段 3：动态证据收集

PRE 根据当前问题规划任务：

1. 搜索相似工单。
2. 查找同版本相关 Bug。
3. 检索历史 Incident。
4. 查找 API Gateway 相关知识文档。
5. 查询相关 PR 和 Commit。
6. 在数据源可用时查询部署和变更记录。

每个结果都应保存来源、时间、权限上下文和可定位信息。

### 阶段 4：问题关联

构建问题关系：

```mermaid
flowchart LR
    P["Problem P-1001"]
    T1["JSM-100"]
    T2["JSM-105"]
    B["BUG-302"]
    I["INC-201"]
    PR["PR-502"]
    C["Confluence Runbook"]

    P --> T1
    P --> T2
    P --> B
    P --> I
    B --> PR
    I --> C
```

上述关系是待分析的关联，不代表已经证明 PR-502 导致了故障。

### 阶段 5：根因假设

Example:

| 候选原因 | 支持证据 | 反对证据或缺口 | 当前状态 |
| --- | --- | --- | --- |
| API Gateway 连接池配置异常 | 相关代码变更、历史相似问题 | 缺少运行时指标证明 | Under Investigation |
| 数据库响应延迟 | 部分超时日志 | 缺少数据库异常记录 | Proposed |
| 网络链路异常 | 部分客户反馈 | 其他请求表现正常 | Proposed |

PRE 根据证据缺口动态安排后续调查。

### 阶段 6：解决方案规划

系统可能建议：

- 检查 API Gateway 连接池配置。
- 对比 3.2.0 和 3.2.1 的配置及代码差异。
- 在测试环境复现。
- 由工程团队评估回滚或修复方案。

建议必须明确风险、执行人和验证标准。

### 阶段 7：业务执行

经授权后：

- 关联已有 Jira Bug，或创建新 Bug。
- 将相关 JSM Ticket 关联到同一 Problem/Incident。
- 更新工单内部备注。
- 生成 Confluence 故障知识草稿。
- 将需要客户确认的回复交给客服审核。

### 阶段 8：解决验证

根据测试、监控、日志和客户反馈判断问题是否解决。

验证失败时，PRE 重新打开调查并更新证据和假设。

### 阶段 9：知识反馈

在问题得到确认后：

- 形成最终问题摘要。
- 记录确认根因和证据。
- 记录有效解决步骤。
- 记录适用版本和影响范围。
- 生成知识草稿。
- 经审核后发布到 Confluence 或知识索引。

## 5.3 多工单合并与重复问题治理

多个客户可能报告相同故障。系统应支持：

- 相似 Problem 检测。
- 将多个 Ticket 关联到一个 Problem。
- 多客户影响范围汇总。
- 对已有 Bug/Incident 的复用。
- 防止重复创建 Bug。
- 冲突证据和不同环境差异的保留。
- Problem 合并与拆分审计。

合并不能仅依赖文本相似度，应结合产品、版本、组件、时间窗口、错误特征和人工确认策略。

---

# 6. Hybrid Wiki-RAG Knowledge Engine

## 6.1 定位

Hybrid Wiki-RAG 是 Customer Service Intelligence 的共享知识基础设施，为 PRE、Ticket Intelligence、Incident Intelligence 和 Agent Workspace 提供统一的知识检索、实体发现和证据获取能力。

它不负责协调完整问题解决流程；PRE 使用它收集证据、发现知识和支持根因分析。

## 6.2 数据来源

初期重点来源：

- Confluence Pages。
- Jira Issues。
- JSM Requests / Incidents。
- Bitbucket Pull Requests。
- Bitbucket Commits（取决于集成能力和授权）。
- 用户上传的支持文档。
- 经授权接入的外部知识源。

后续可扩展部署记录、监控、日志、告警和产品遥测数据源。

## 6.3 Knowledge Compilation Pipeline

```mermaid
flowchart TD
    A["Source Connectors"] --> B["Document / Object Ingestion"]
    B --> C["Parsing and Normalization"]
    C --> D["Entity Extraction"]
    D --> E["Claim Extraction"]
    E --> F["Evidence Linking"]
    F --> G["Permission and Provenance Mapping"]
    G --> H["Knowledge Compilation"]
    H --> I["Search Indexes and Knowledge Graph"]
    I --> J["Retrieval and Reranking"]
    J --> K["Evidence Validation"]
    K --> L["Consumers: PRE / Agents / Workspace"]
```

### 6.3.1 Entity Extraction

识别：

- Customer。
- Product。
- Product Version。
- Service。
- Component。
- Ticket。
- Bug。
- Incident。
- Pull Request。
- Commit。
- Release。
- Runbook。
- Error Code。

### 6.3.2 Claim Extraction

将文档中的知识表达为可追溯的声明，例如：

- 某版本存在特定 Bug。
- 某服务依赖某组件。
- 某故障表现为特定错误码。
- 某操作步骤能够缓解特定症状。
- 某 PR 修复了某个 Bug。

每条 Claim 必须保留来源和证据片段。模型抽取的 Claim 不能自动视为已验证事实。

### 6.3.3 Evidence Linking

将 Claim 与源文档、段落、工单、代码变更或其他可定位对象关联。

### 6.3.4 Domain Ontology

初期 Customer Service Domain Ontology 包括：

- Customer。
- Product。
- Version。
- Service。
- Component。
- Problem。
- Symptom。
- Ticket。
- Incident。
- Bug。
- Change。
- PullRequest。
- Commit。
- Runbook。
- Resolution。
- Evidence。

## 6.4 Hybrid Retrieval

检索策略组合：

1. Keyword / BM25 Retrieval。
2. Vector Retrieval。
3. Entity-based Retrieval。
4. Relationship / Graph Traversal。
5. Metadata Filtering。
6. Permission Filtering。
7. Candidate Fusion。
8. Reranking。
9. Evidence Validation。

推荐逻辑：

```text
Query + Problem Context
        |
        v
Query Understanding
        |
        +--> Keyword Retrieval
        +--> Vector Retrieval
        +--> Entity Retrieval
        +--> Graph Retrieval
        |
        v
Candidate Fusion
        |
        v
Permission Filtering
        |
        v
Reranking
        |
        v
Evidence Validation
        |
        v
Evidence Set
```

具体算法、Embedding 模型、向量数据库和图存储选型属于后续技术设计，不在本产品文档中预设为已确定方案。

## 6.5 知识生命周期

```mermaid
stateDiagram-v2
    [*] --> Ingested
    Ingested --> Parsed
    Parsed --> Compiled
    Compiled --> Indexed
    Indexed --> Active
    Active --> Stale
    Active --> Superseded
    Stale --> Revalidated
    Revalidated --> Active
    Superseded --> Archived
    Active --> Archived
```

## 6.6 权限与知识派生

知识编译不能破坏源系统权限。

- 每个 Source Object 保存来源系统和权限上下文。
- Claim 和 Evidence 保存其来源依赖。
- 由多个受限来源生成的派生知识，必须计算可见范围。
- 检索、图遍历、缓存、展示、导出均需执行权限检查。
- 权限变更、源对象删除和连接器失效应触发索引更新或失效处理。

不得因为将 Confluence 或 Jira 内容编译进统一知识库，就使原本无权访问的用户获得信息。

---

# 7. Agent Architecture

## 7.1 定位

Agent 是可被 PRE 或用户交互层调用的智能执行能力，不是业务状态的唯一存储位置，也不是整个产品的工作流控制中心。

## 7.2 Agent 能力

The following capabilities may be configured according to actual need:

| Agent 能力 | 主要职责 |
| --- | --- |
| Ticket Analysis Agent | 工单理解、症状提取 |
| Knowledge Research Agent | 知识检索和证据整理 |
| Incident Analysis Agent | Incident 关联和影响分析 |
| Code Analysis Agent | PR、Commit 和代码变更分析 |
| Root Cause Analysis Agent | 候选根因推理 |
| Solution Planning Agent | 解决方案规划 |
| Customer Communication Agent | 客户回复草稿 |
| Knowledge Curation Agent | 知识草稿和知识质量检查 |

这些是能力边界，不要求始终部署为八个独立 Agent。可以由一个或多个 Agent、模型调用或确定性服务实现。

## 7.3 PRE 与 Agent 的关系

```mermaid
flowchart TB
    U["User / JSM Event"] --> PRE["Problem Resolution Engine"]
    PRE --> PLAN["Dynamic Investigation Planner"]
    PLAN --> TASK["Task Scheduler"]
    TASK --> A1["Ticket Analysis Capability"]
    TASK --> A2["Knowledge Research Capability"]
    TASK --> A3["Incident Analysis Capability"]
    TASK --> A4["Code Analysis Capability"]
    A1 --> E["Evidence and Result Store"]
    A2 --> E
    A3 --> E
    A4 --> E
    E --> PRE
    PRE --> RCA["Root Cause and Solution Process"]
    RCA --> WF["Controlled Workflow Executor"]
```

PRE 负责：

- 业务状态。
- 调查计划。
- 任务依赖。
- 执行策略。
- 结果校验。
- 业务审批。
- 操作幂等。
- 审计与恢复。

Agent 负责：

- 理解和推理。
- 检索任务。
- 信息抽取。
- 证据分析。
- 生成建议。
- 在授权工具范围内执行指定任务。

## 7.4 Rovo 的角色

Rovo 可承担 Atlassian 生态内的用户侧 Agent 交互和能力入口。

建议通过受支持的 Rovo Agent、Forge 扩展点和应用动作与 CSI 协作。

必须在详细设计中验证：

- 可用的 Rovo Agent 配置和调用方式。
- Forge Actions 的暴露和授权机制。
- 上下文传递方式。
- 用户身份与权限传递。
- 结果回传和错误处理。
- 适用的产品计划、限制和配额。

不能把 Rovo 当作任意可程序化调用的通用 LLM Endpoint，也不能把 PRE 的持久化状态依赖在 Rovo 对话历史上。

---

# 8. Atlassian Forge Platform Architecture

## 8.1 平台定位

Atlassian Forge 是产品的主要应用托管和 Atlassian 生态集成平台。

Recommended responsibility split:

| Forge / Atlassian 能力 | 产品职责 |
| --- | --- |
| Forge UI / Custom UI | 工单面板、工作台、管理界面 |
| Forge Functions / Resolvers | UI 请求处理、轻量业务逻辑、授权 API 调用 |
| Forge Events / Triggers | 处理受支持的事件触发 |
| Forge Containers | 承载需要容器化运行的处理服务（遵循平台限制） |
| Forge SQL | 结构化业务数据、状态和元数据 |
| Forge Object Store | 文件、对象和较大内容的持久化存储 |
| Rovo | 用户侧 Agent 交互能力 |
| Jira / JSM APIs | 工单和项目业务数据 |
| Confluence APIs | 知识文档读取和写入 |
| Bitbucket APIs | PR、Commit 等代码协作数据 |

以上是目标职责映射，不代表每一项能力都适用于所有 Forge 产品计划或运行场景。具体模块和 API 应在实现前核对最新官方文档。

## 8.2 推荐逻辑架构

```mermaid
flowchart TB
    subgraph UI["Presentation Layer"]
        JSMUI["JSM Issue Panel"]
        JIRAUI["Jira Issue Panel"]
        CONFUI["Confluence UI / Macro"]
        WS["Service Workspace"]
        ROVO["Rovo Agent"]
    end

    subgraph APP["Forge Application Layer"]
        RES["Resolvers / Functions"]
        EVT["Events / Triggers"]
        ACTION["Forge Actions"]
    end

    subgraph CORE["Business and Intelligence Layer"]
        PRE["Problem Resolution Engine"]
        RAG["Hybrid Wiki-RAG"]
        AGENT["Agent Capabilities"]
        INT["Atlassian Integration"]
        POLICY["Permission / Policy / Audit"]
    end

    subgraph STORAGE["Persistence Layer"]
        SQL["Forge SQL"]
        OBJ["Forge Object Store"]
        IDX["Search / Vector Index Adapter"]
    end

    subgraph ATL["Atlassian Products"]
        JSM["Jira Service Management"]
        JIRA["Jira"]
        CONFL["Confluence"]
        BB["Bitbucket"]
    end

    UI --> APP
    APP --> CORE
    PRE --> RAG
    PRE --> AGENT
    PRE --> INT
    PRE --> POLICY
    CORE --> STORAGE
    INT --> ATL
```

## 8.3 Forge Functions

适合：

- UI Resolver。
- 轻量业务逻辑。
- 用户身份上下文处理。
- Atlassian API 调用。
- 事件入口和任务触发。
- 轻量数据校验。

不建议把长时间、多阶段、需要复杂恢复的调查流程全部实现为单次 Function 调用。

## 8.4 Forge Containers

可用于承载容器化的知识处理、检索或业务服务，但必须遵守 Forge Containers 的实际运行约束。

重要原则：

- 容器应按无状态服务设计。
- 不依赖容器本地文件系统保存持久业务数据。
- 不假设容器等同于可长期运行的通用 Kubernetes 节点。
- 业务状态、任务状态和结果必须保存在持久化存储。
- 长任务需要拆分为可恢复步骤，并结合平台支持的异步或事件机制。

## 8.5 Forge SQL

建议用于：

- Problem 和 Investigation 状态。
- Evidence 元数据。
- Hypothesis 和 Relationship。
- Task 和依赖关系。
- Workflow Execution。
- Approval。
- Audit Event。
- 租户配置和策略。

Forge SQL 不应未经验证就被当作完整的向量数据库或图数据库。初期可采用关系型元数据、外部化检索适配器和可替换索引设计。

## 8.6 Forge Object Store

建议用于：

- 归一化后的文档对象。
- 较大的解析结果。
- 原始附件或派生文件（在权限和保留策略允许时）。
- 知识编译产物。
- 大型调查报告。

必须制定对象生命周期、访问控制、删除和版本策略。

## 8.7 外部服务扩展

当 Forge 原生能力无法满足检索规模、数据处理或计算需求时，可通过受控服务适配器连接外部服务，例如：

- PostgreSQL。
- 专用向量检索服务。
- 搜索引擎。
- 图数据服务。
- 模型服务。
- 日志、监控和部署平台。

外部服务不是默认前提，应基于规模、成本、数据驻留、合规和 Forge 限制做决策。

---

# 9. 数据架构

## 9.1 数据分层

| 数据层 | 内容 | 典型存储 |
| --- | --- | --- |
| Source Layer | Jira、JSM、Confluence、Bitbucket 原始对象 | 源系统 |
| Normalized Object Layer | 标准化对象和文档 | Object Store / SQL |
| Knowledge Layer | Entity、Claim、Evidence、Relationship | SQL / 可扩展知识存储 |
| Index Layer | Keyword、Vector、Entity 索引 | Forge 内部能力或外部索引 |
| Problem Runtime Layer | Problem、Investigation、Task、Hypothesis | SQL |
| Workflow Layer | Action、Approval、Execution | SQL |
| Interaction Layer | 用户请求、Agent 交互摘要 | 按保留策略存储 |
| Audit Layer | 操作、决策、权限和执行记录 | SQL / 审计存储 |

## 9.2 核心实体模型

```mermaid
erDiagram
    CUSTOMER ||--o{ TICKET : submits
    PROBLEM ||--o{ TICKET : groups
    PROBLEM ||--o{ INVESTIGATION : has
    INVESTIGATION ||--o{ TASK : contains
    PROBLEM ||--o{ EVIDENCE : collects
    PROBLEM ||--o{ HYPOTHESIS : evaluates
    HYPOTHESIS }o--o{ EVIDENCE : supported_by
    PROBLEM ||--o{ RELATIONSHIP : discovers
    PROBLEM ||--o{ RESOLUTION_PLAN : proposes
    RESOLUTION_PLAN ||--o{ VALIDATION : validated_by
    PROBLEM ||--o{ WORKFLOW_EXECUTION : triggers
    PROBLEM ||--o{ KNOWLEDGE_ARTIFACT : produces
```

## 9.3 核心数据对象

### Problem

| 字段 | 说明 |
| --- | --- |
| problem_id | 内部唯一 ID |
| tenant_id | 租户 ID |
| title | 问题标题 |
| description | 问题描述 |
| status | 问题状态 |
| severity | 严重程度 |
| problem_type | 问题类型 |
| primary_customer_id | 主要客户 |
| product_id | 产品 |
| affected_versions | 受影响版本 |
| created_at | 创建时间 |
| updated_at | 更新时间 |
| resolved_at | 解决时间 |

### Investigation

| 字段 | 说明 |
| --- | --- |
| investigation_id | 调查 ID |
| problem_id | 所属 Problem |
| status | 调查状态 |
| plan_version | 当前计划版本 |
| objective | 调查目标 |
| budget | 任务、时间或成本预算 |
| started_at | 开始时间 |
| completed_at | 完成时间 |

### Investigation Task

| 字段 | 说明 |
| --- | --- |
| task_id | 任务 ID |
| investigation_id | 调查 ID |
| task_type | 任务类型 |
| input_ref | 输入引用 |
| dependency_ids | 依赖任务 |
| status | 状态 |
| assigned_capability | Agent 或服务能力 |
| retry_count | 重试次数 |
| idempotency_key | 幂等键 |
| result_ref | 结果引用 |

### Evidence

| 字段 | 说明 |
| --- | --- |
| evidence_id | 证据 ID |
| problem_id | 关联 Problem |
| source_system | 来源系统 |
| source_object_id | 来源对象 ID |
| source_locator | 来源定位信息 |
| evidence_type | 证据类型 |
| content_ref | 内容引用 |
| observed_at | 证据所描述事件的时间 |
| collected_at | 采集时间 |
| permission_context | 权限上下文 |
| validation_status | 验证状态 |

### Hypothesis

| 字段 | 说明 |
| --- | --- |
| hypothesis_id | 假设 ID |
| problem_id | 关联 Problem |
| description | 候选根因描述 |
| status | 假设状态 |
| supporting_evidence_ids | 支持证据 |
| contradicting_evidence_ids | 反对证据 |
| confidence | 置信度或等级 |
| rationale | 推理说明 |
| confirmed_by | 确认主体 |
| confirmed_at | 确认时间 |

### Relationship

| 字段 | 说明 |
| --- | --- |
| relationship_id | 关系 ID |
| source_entity | 起点实体 |
| target_entity | 终点实体 |
| relationship_type | 关系类型 |
| evidence_ids | 关系依据 |
| confidence | 关联置信程度 |
| status | Proposed / Verified / Rejected |

### Resolution Plan

| 字段 | 说明 |
| --- | --- |
| plan_id | 方案 ID |
| problem_id | 关联 Problem |
| hypothesis_id | 目标假设 |
| actions | 操作步骤 |
| risk | 风险 |
| rollback_plan | 回滚方案 |
| approval_policy | 审批策略 |
| validation_criteria | 验证标准 |
| status | 方案状态 |

### Workflow Execution

| 字段 | 说明 |
| --- | --- |
| execution_id | 执行 ID |
| problem_id | 关联 Problem |
| action_type | 外部业务动作 |
| target_system | 目标系统 |
| target_object_id | 目标对象 |
| idempotency_key | 幂等键 |
| requested_by | 发起主体 |
| approved_by | 审批主体 |
| status | 执行状态 |
| result | 执行结果 |
| executed_at | 执行时间 |

以上为逻辑数据模型。字段类型、索引、外键策略、版本迁移和保留策略应在数据架构详细设计中确定。

## 9.4 多租户模型

所有内部业务数据必须有明确的租户边界。

至少包括：

- tenant_id。
- Atlassian site / installation 标识。
- Source system 标识。
- Source object ID。
- 用户身份和权限上下文。
- 数据保留和删除策略。

跨租户数据访问默认禁止，除非存在明确的产品设计、用户授权和合规依据。

---

# 10. Problem Lifecycle 与状态管理

## 10.1 Problem 状态

建议将 Problem 状态与 Investigation 状态分开管理。

Problem 状态：

```mermaid
stateDiagram-v2
    [*] --> Open
    Open --> Investigating
    Investigating --> AwaitingInformation
    AwaitingInformation --> Investigating
    Investigating --> AwaitingApproval
    AwaitingApproval --> InResolution
    InResolution --> Validation
    Validation --> Resolved
    Validation --> Investigating
    Resolved --> Reopened
    Reopened --> Investigating
    Resolved --> Closed
    Open --> Closed
```

Suggested meanings:

| 状态 | 含义 |
| --- | --- |
| Open | 问题已创建，尚未正式调查 |
| Investigating | 正在收集证据和分析 |
| AwaitingInformation | 等待客户或内部团队补充信息 |
| AwaitingApproval | 等待业务操作审批 |
| InResolution | 正在执行解决方案 |
| Validation | 正在验证解决结果 |
| Resolved | 已确认解决 |
| Reopened | 问题复发或验证失败后重新打开 |
| Closed | 流程关闭 |

## 10.2 Investigation 状态

- Planned.
- Running.
- Partially Completed.
- Blocked.
- Awaiting Human Input.
- Completed.
- Failed.
- Cancelled.

## 10.3 状态一致性

- Problem 是业务问题的主状态。
- Investigation 是一次或多次调查活动。
- Task 是调查中的可执行工作单元。
- Workflow Execution 是对外部系统的操作记录。
- Validation 是解决效果的证据记录。

不能用单个 Agent 会话状态代替这些业务状态。

---

# 11. Atlassian Integration Architecture

## 11.1 Jira Service Management

主要读取：

- Request / Issue。
- Description。
- Comments。
- Request Type。
- Priority。
- Status。
- Customer / Reporter。
- SLA 信息（以授权和 API 可用性为准）。
- Attachments（遵循访问控制）。

主要写入：

- Internal Comment。
- Customer Reply。
- Issue Field Update。
- Status Transition。
- Link / Relationship（使用受支持的 API）。

## 11.2 Jira

主要读取：

- Bug。
- Task。
- Epic。
- Component。
- Version。
- Issue Link。
- Status。
- Labels。
- Fix Version。
- 关联开发信息。

主要写入：

- 创建 Bug。
- 更新 Bug。
- 关联 Issue。
- 添加调查记录。
- 更新处理状态。

创建 Bug 前应先执行重复问题检测，并记录创建依据。

## 11.3 Confluence

主要读取：

- 故障处理手册。
- 技术设计文档。
- FAQ。
- 已知问题。
- 历史复盘。
- 产品和组件文档。

主要写入：

- 故障知识草稿。
- 已验证解决方案草稿。
- 过期知识更新建议。
- 关联问题和证据的知识记录。

正式发布必须遵循空间权限和知识审核策略。

## 11.4 Bitbucket

主要读取：

- Pull Request。
- Commit Metadata。
- PR 描述和状态。
- 关联 Jira Issue（若存在）。
- 变更文件列表及其他受授权信息。

代码级 RCA 需要额外建立：

1. Jira Bug 与 PR / Commit 的关联。
2. PR 修改文件与代码模块的映射。
3. 产品组件与代码模块的映射。
4. Release / Deployment 与 PR 的映射。
5. 故障发生时间与变更上线时间的关联。
6. 历史故障与修复 PR 的关联。

仅仅发现某个 Bug 关联一个 PR，并不能证明该 PR 导致当前故障。

## 11.5 Connector 设计原则

- 每个 Connector 明确支持的对象和操作。
- 读取与写入权限分离。
- 统一错误码和重试策略。
- 保存来源对象 ID 和链接。
- 支持分页、限流和增量同步。
- 写操作使用幂等键或等效去重机制。
- 不在应用侧扩大用户权限。
- Connector 失败不得静默丢弃关键证据。

---

# 12. Security, Permission & Governance

## 12.1 安全原则

- Least Privilege.
- User-context-aware Access.
- Source Permission Preservation.
- Explicit Action Authorization.
- Human Approval for High-impact Actions.
- Complete Audit Trail.
- Tenant Isolation.

## 12.2 权限链路

权限必须贯穿：

1. 源数据采集。
2. 文档解析。
3. Entity / Claim / Evidence 派生。
4. 索引构建。
5. 检索和图遍历。
6. Agent 上下文。
7. 缓存。
8. UI 展示。
9. 导出。
10. 外部业务操作。

## 12.3 Action Risk Levels

| 等级 | 类型 | 示例 | 建议控制 |
| --- | --- | --- | --- |
| L0 | Read | 查询工单、读取文档 | 用户和应用权限校验 |
| L1 | Analyze | 摘要、分类、根因建议 | 保存分析依据 |
| L2 | Draft | 回复草稿、知识草稿 | 用户审核 |
| L3 | Business Write | 创建 Bug、更新工单、关联对象 | 策略授权或审批 |
| L4 | High Impact | 对外发送高风险结论、影响关键业务状态 | 强审批或外部控制流程 |

## 12.4 审计事件

至少记录：

- 用户或 Agent 身份。
- 租户和来源系统。
- Problem / Investigation / Task ID。
- 使用的证据引用。
- 模型或规则生成的建议。
- 审批请求和审批结果。
- 外部操作请求。
- 外部操作结果。
- 时间戳。
- 失败和重试记录。

审计日志不应把敏感源数据无差别复制到一个权限更宽松的存储区域。

---

# 13. Forge UI Architecture

## 13.1 UI 入口

| UI 入口 | 目标用户 | 主要功能 |
| --- | --- | --- |
| JSM Issue Panel | 客服、技术支持 | Ticket Intelligence、PRE 调查面板 |
| JSM Queue / Project View | Support Lead | 队列分析、SLA 风险 |
| Jira Issue Panel | 开发人员 | Bug 与 Problem 关联、证据摘要 |
| Confluence Extension / Macro | 知识管理员 | 知识草稿、证据和问题关联 |
| Service Workspace | 支持团队 | Problem 调查与客户视图 |
| Admin Console | 管理员 | Connector、权限、策略和配置 |
| Rovo Agent | 所有授权用户 | 自然语言交互和操作入口 |

具体 Forge UI 模块选择应依据 Atlassian 当前支持的模块和产品上下文验证。

## 13.2 JSM Ticket Intelligence Panel

建议包含：

- Ticket Summary。
- Problem Classification。
- Extracted Symptoms。
- Customer Context。
- Similar Tickets。
- Related Incidents / Bugs。
- Recommended Knowledge。
- SLA Risk。
- Start / View Investigation。

## 13.3 Problem Resolution Workspace

这是 PRE 的主要交互界面。

建议区域：

1. Problem Overview：问题摘要、状态、影响范围。
2. Investigation Timeline：调查过程和任务状态。
3. Evidence Explorer：证据列表、来源、时间和权限。
4. Relationship Graph：Ticket、Bug、Incident、PR 等实体关系。
5. Hypothesis Board：候选根因、支持与反对证据。
6. Resolution Plan：排查和修复建议。
7. Validation Panel：验证标准和结果。
8. Action Center：待审批和已执行操作。
9. Audit Trail：调查和操作记录。

## 13.4 Customer 360

建议展示：

- 客户基本信息。
- 产品和服务。
- 客户工单历史。
- 当前未解决 Problem。
- 关联 Incident。
- SLA 和响应情况。
- 重复问题趋势。
- 客户影响和风险提示。

---

# 14. API Architecture

以下为逻辑 API 分组，实际 API 协议、路径和鉴权方式在详细设计中确定。

## 14.1 Problem Resolution API

```text
POST   /problems
GET    /problems/{problem_id}
PATCH  /problems/{problem_id}
POST   /problems/{problem_id}/investigations
GET    /problems/{problem_id}/timeline
GET    /problems/{problem_id}/evidence
GET    /problems/{problem_id}/hypotheses
GET    /problems/{problem_id}/relationships
POST   /problems/{problem_id}/resolution-plans
POST   /problems/{problem_id}/validations
```

## 14.2 Investigation API

```text
POST   /investigations/{investigation_id}/plan
GET    /investigations/{investigation_id}/tasks
POST   /investigations/{investigation_id}/tasks
POST   /investigations/{investigation_id}/replan
POST   /investigations/{investigation_id}/pause
POST   /investigations/{investigation_id}/resume
POST   /investigations/{investigation_id}/cancel
```

## 14.3 Knowledge API

```text
POST   /knowledge/search
GET    /knowledge/entities/{entity_id}
GET    /knowledge/evidence/{evidence_id}
POST   /knowledge/compile
POST   /knowledge/drafts
POST   /knowledge/feedback
```

## 14.4 Workflow API

```text
POST   /workflow/actions
GET    /workflow/actions/{action_id}
POST   /workflow/actions/{action_id}/approve
POST   /workflow/actions/{action_id}/reject
POST   /workflow/actions/{action_id}/execute
GET    /workflow/executions/{execution_id}
```

## 14.5 API 通用要求

- 身份与租户上下文校验。
- 源系统权限检查。
- 请求幂等。
- 分页和过滤。
- 统一错误结构。
- 关联 Trace ID。
- 操作审计。
- 速率限制。
- 异步任务状态查询。
- 版本兼容策略。

---

# 15. SLA Risk Prediction

## 15.1 产品定位

SLA Risk Prediction 用于识别工单可能无法在 SLA 期限内完成的风险，帮助 Support Lead 提前干预。

它属于 Ticket / Service Intelligence 能力，可向 PRE 提供优先级和调查时限信息，但不负责替代 JSM 原生 SLA 计时和策略。

## 15.2 可能的特征

- 剩余 SLA 时间。
- 当前工单状态。
- 工单优先级。
- 问题类型。
- 当前队列负载。
- 历史同类问题解决时间。
- 是否等待客户信息。
- 是否依赖开发团队。
- 是否关联已知 Incident。
- 客户等级和合同服务要求（在授权范围内）。

## 15.3 预测能力成熟度

初期可以先采用规则和统计基线：

- SLA 剩余时间阈值。
- 工单状态停留时间。
- 历史同类工单解决时长。
- 等待外部团队的时间。

具备足够历史数据后，再评估分类模型、生存分析或其他预测方法。

必须通过历史回测、校准、误报率和漏报率评估后才能对外提供可靠预测指标。

---

# 16. Domain Pack Architecture

为支持不同客服业务和未来领域扩展，建议采用：

**Generic Intelligence Infrastructure + Customer Service Domain Pack**

Domain Pack 可包含：

```text
customer-service-domain-pack/
├── ontology/
│   ├── entities.yaml
│   ├── relationships.yaml
│   └── terminology.yaml
├── schemas/
│   ├── problem.schema.json
│   ├── symptom.schema.json
│   ├── evidence.schema.json
│   └── resolution.schema.json
├── claim-types/
├── evidence-rules/
├── correlation-rules/
├── validation-rules/
├── workflow-policies/
├── agent-capabilities/
├── prompts/
└── evaluation/
```

Domain Pack 定义领域知识和策略，不应承载核心执行引擎的底层状态管理逻辑。

---

# 17. 非功能需求

以下是目标指标，必须在试点中测量和校准，不应视为已验证的平台承诺。

| 类别 | 目标或要求 |
| --- | --- |
| 响应性能 | 常规 UI 查询应保持交互式响应；复杂调查采用异步任务 |
| 可恢复性 | Function、Container 或 Agent 中断后可从持久化状态恢复 |
| 幂等性 | 重试不得造成重复创建 Bug 或重复发送客户回复 |
| 可追溯性 | 根因和解决建议能够追溯到证据及来源 |
| 权限安全 | 所有检索、派生和展示均遵守源权限 |
| 可扩展性 | Connector、Domain Pack、索引实现可扩展 |
| 可观测性 | 任务、模型调用、检索、外部 API 和工作流均有 Trace |
| 可维护性 | 子系统职责清晰，数据模型有版本管理 |
| 可审计性 | 关键业务动作具有完整审计记录 |
| 成本控制 | 支持任务预算、检索预算、模型调用预算和限流 |
| 可解释性 | 区分事实、推断、假设和确认结论 |

---

# 18. 部署架构

## 18.1 初始部署建议

```mermaid
flowchart TB
    USER["Atlassian Users"]
    USER --> UI["Forge UI"]
    UI --> FUNC["Forge Functions / Resolvers"]
    FUNC --> PRE["PRE Services"]
    FUNC --> ATL["Atlassian API Connectors"]

    PRE --> SQL["Forge SQL"]
    PRE --> OBJ["Forge Object Store"]
    PRE --> RAG["Hybrid Wiki-RAG Services"]
    PRE --> AGENT["Agent / Model Capabilities"]
    PRE --> WF["Workflow Executor"]

    ATL --> JSM["JSM"]
    ATL --> JIRA["Jira"]
    ATL --> CONF["Confluence"]
    ATL --> BB["Bitbucket"]

    RAG --> SQL
    RAG --> OBJ
    RAG --> IDX["Search / Vector Adapter"]
```

## 18.2 部署原则

- Forge Functions 负责轻量请求和事件入口。
- PRE 的状态必须持久化，不依赖单次函数执行或 Agent 会话。
- 长任务拆成可恢复任务单元。
- Forge Containers 若使用，应按无状态方式设计。
- Forge SQL 保存结构化状态和关系元数据。
- Object Store 保存较大对象和处理产物。
- 检索索引采用可替换适配器。
- 外部服务只在平台能力或业务规模确有需要时引入。

## 18.3 异步与恢复

需要支持：

- Task 状态持久化。
- Lease / Lock 或等效并发控制。
- 重试和退避。
- 超时。
- 幂等键。
- Dead-letter 或失败任务管理。
- 人工恢复。
- 任务取消。
- 运行预算和最大调查深度。

具体队列、调度和事件机制必须选择 Forge 当前支持的实现方式，不预设平台提供任意常驻 Worker。

---

# 19. 产品路线图

## Phase 1: Core Support Intelligence

目标：建立客服智能基础能力。

- JSM 集成。
- Ticket Intelligence。
- Similar Ticket Search。
- Confluence 知识检索。
- 基础 Customer Context。
- JSM 工单智能面板。
- 基础权限和审计。

## Phase 2: Problem Resolution Engine Core

目标：建立问题解决闭环的核心状态和协调能力。

- Problem 数据模型。
- Problem 与 Ticket 关联。
- Investigation 状态机。
- 动态调查任务规划。
- Evidence Store。
- Evidence Provenance。
- 基础 Problem Correlation。
- 调查时间线和人工接管。

## Phase 3: Root Cause & Resolution Intelligence

目标：从信息聚合升级为根因分析和解决方案规划。

- Hypothesis 模型。
- 支持与反对证据。
- Jira Bug 关联。
- Incident Correlation。
- Bitbucket PR / Commit 关联。
- Solution Planner。
- Resolution Validation。
- Bug 创建和关联策略。

## Phase 4: Workflow Automation & Knowledge Feedback

目标：推动业务操作并沉淀知识。

- Workflow Executor。
- Action Risk Policy。
- 审批机制。
- JSM 更新和回复草稿。
- Jira Bug 创建与更新。
- Confluence 知识草稿。
- 解决结果反馈。
- 审计和幂等增强。

## Phase 5: Customer Success Intelligence

目标：从问题处理延伸到客户运营。

- Customer 360。
- Customer Impact Analysis。
- SLA Risk Prediction。
- 重复问题趋势。
- 客户风险和健康度分析。
- 管理报告。

## Phase 6: Intelligence Platform Extension

目标：增强平台通用性。

- Domain Pack。
- 更多数据源 Connector。
- 外部检索和图能力。
- 更丰富的 Agent Capability。
- 可配置调查策略。
- 多产品和多业务领域扩展。

---

# 20. 商业模式

## 20.1 目标客户

- 使用 Jira Service Management 的 SaaS 公司。
- 企业 IT 服务支持团队。
- 软件产品技术支持团队。
- 有复杂客户工单和跨团队故障处理需求的企业。
- Atlassian 生态服务商和企业解决方案团队。

## 20.2 价值定价方向

可考虑：

- 按 Agent / Support Seat 订阅。
- 按工单量或 Problem 调查量分层。
- 高级 RCA 和 Incident Intelligence 套餐。
- Customer Success Analytics 套餐。
- 企业级知识治理、审计和集成能力。

具体计价单位应结合 Atlassian Marketplace 规则、模型成本和客户使用模式验证。

## 20.3 差异化

| 传统能力 | Customer Service Intelligence |
| --- | --- |
| 工单分类 | 工单理解并建立 Problem |
| 知识库搜索 | 证据检索和来源追溯 |
| 相似工单推荐 | 跨工单、Incident、Bug 和变更关联 |
| AI 回复建议 | 基于调查结果生成可审核回复 |
| 单次 RCA 文本 | 有状态的假设、证据和验证过程 |
| 自动创建 Issue | 检查重复、执行授权和审计 |
| 解决后关闭工单 | 验证解决效果并反馈知识 |

---

# 21. 风险与关键架构决策

## 21.1 关键架构决策

| 编号 | 决策 | 原因 |
| --- | --- | --- |
| ADR-001 | PRE 作为核心业务子系统，而非独立 Agent | 需要持久状态、恢复、审计和跨模块协调 |
| ADR-002 | Problem 作为跨工单业务对象 | 一个问题可能关联多个客户工单、Bug 和 Incident |
| ADR-003 | 采用动态证据驱动调查 | 避免固定流水线和无目标 Agent 调用 |
| ADR-004 | Evidence 与 Hypothesis 分离 | 防止推断被误认为事实 |
| ADR-005 | 关联与因果分离 | 相似或相关不等于根因 |
| ADR-006 | Solution 必须有验证机制 | 防止仅生成建议就宣称问题解决 |
| ADR-007 | 业务操作受策略控制 | 防止未经授权的外部写入 |
| ADR-008 | 知识系统保留来源权限 | 防止派生知识泄露 |
| ADR-009 | Agent 不作为唯一状态存储 | 会话上下文不能替代业务持久化 |
| ADR-010 | 检索索引可插拔 | Forge 原生存储不预设为完整向量或图平台 |

## 21.2 主要风险

### 数据质量风险

工单内容不完整、版本信息缺失、Bug 与 PR 未关联，会影响根因分析。

应对：结构化补充信息、来源质量评分、证据缺口管理。

### 证据误关联风险

文本相似可能导致不同问题被错误合并。

应对：多维关联特征、置信度阈值、人工确认和可撤销关联。

### 根因幻觉风险

模型可能将相关变更误判为故障根因。

应对：支持/反对证据、因果关系验证、确认主体和审计。

### 自动化操作风险

错误创建 Bug、修改工单或发送客户回复可能产生业务影响。

应对：操作分级、审批、幂等、执行前预览和审计。

### 权限泄露风险

知识编译和检索可能绕过源系统权限。

应对：源权限继承、派生权限计算、检索时授权和权限变更同步。

### Forge 平台限制风险

运行时间、存储、API、事件、网络和产品计划限制可能影响实现。

应对：开发前验证官方能力，设计异步任务和可替换服务边界。

### SLA 预测风险

缺乏足够历史数据时，模型预测可能不可靠。

应对：先规则基线，后模型训练；持续评估误报和漏报。

---

# 22. 验收标准

## 22.1 Ticket Intelligence

- 能够读取授权范围内的 JSM 工单。
- 能提取核心症状和结构化字段。
- 能检索相似工单和知识。
- 输出结果能定位来源。

## 22.2 Problem Resolution Engine

- 能从工单创建 Problem。
- 能将多个 Ticket 关联到同一 Problem。
- 能创建和恢复 Investigation。
- 能根据证据缺口生成调查任务。
- 能保存任务依赖和执行结果。
- 能维护 Evidence、Hypothesis 和 Relationship。
- 能区分候选根因和确认根因。
- 能生成解决方案及验证标准。
- 能处理验证失败和重新调查。
- 能记录业务操作审批和执行结果。
- 能追溯完整调查时间线。

## 22.3 Hybrid Wiki-RAG

- 能接入授权知识来源。
- 能进行混合检索。
- 能返回来源和证据定位。
- 能实施源权限过滤。
- 能处理知识更新和失效。

## 22.4 Workflow Execution

- 能检查重复 Bug。
- 能按策略创建或关联 Jira Bug。
- 能更新授权范围内的 JSM 对象。
- 能创建 Confluence 知识草稿。
- 写操作具备幂等和审计。
- 高风险操作遵循审批策略。

## 22.5 Customer Intelligence

- 能聚合授权范围内的客户问题记录。
- 能识别受影响客户。
- 能展示客户问题历史和趋势。
- 能提供 SLA 风险信息，并明确预测依据和限制。

---

# 23. 后续子系统技术规范

After the overall product document is complete, engineering design should proceed in this order:

| 顺序 | 文档 | 核心内容 |
| --- | --- | --- |
| 1 | Problem Resolution Engine — System Architecture & Technical Specification | Problem Model、Investigation Planner、State Machine、Evidence Graph、RCA、Validation、Workflow Executor |
| 2 | Hybrid Wiki-RAG — System Architecture & Technical Specification | Ingestion、Knowledge Compilation、Ontology、Hybrid Retrieval、Permission-aware Index |
| 3 | Atlassian Integration — Technical Specification | JSM、Jira、Confluence、Bitbucket Connector、事件和 API |
| 4 | Agent Runtime & Orchestration — Technical Specification | 动态任务规划、Agent Capability、调度、执行、恢复和治理 |
| 5 | Security & Permission Architecture | 权限继承、派生权限、授权、审批、审计 |
| 6 | Customer Intelligence — SRS | Customer 360、影响分析、客户风险 |
| 7 | Ticket & Incident Intelligence — SRS | 分类、相似工单、Incident 关联和 SLA 风险 |

PRE 的详细技术规范应优先完成，因为它决定整个产品如何把检索、Agent、分析和 Atlassian 操作组织成可恢复、可审计的业务闭环。

---

# 24. 最终产品架构总结

Customer Service Intelligence 的核心不再是若干独立 AI 功能的集合，而是一个以客户问题为中心、以证据为基础、以业务解决为目标的智能系统。

整体关系：

```mermaid
flowchart TB
    USER["Customer Support / Engineering / Customer Success"]
    USER --> ENTRY["JSM / Service Workspace / Rovo"]

    ENTRY --> PRE["Problem Resolution Engine"]

    PRE --> UNDER["Problem Understanding & Context"]
    PRE --> PLAN["Dynamic Investigation Planning"]
    PRE --> EVIDENCE["Evidence Collection"]
    PRE --> CORR["Problem Correlation"]
    PRE --> RCA["Root Cause Analysis"]
    PRE --> SOL["Solution Planning"]
    PRE --> VALID["Resolution Validation"]
    PRE --> EXEC["Controlled Workflow Execution"]
    PRE --> FEEDBACK["Knowledge Feedback"]

    EVIDENCE --> RAG["Hybrid Wiki-RAG"]
    CORR --> GRAPH["Entity & Evidence Graph"]
    RCA --> GRAPH

    EXEC --> JIRA["Jira"]
    EXEC --> JSM["Jira Service Management"]
    EXEC --> CONF["Confluence"]

    RAG --> KNOW["Knowledge Intelligence"]
    FEEDBACK --> KNOW

    PRE --> AUDIT["State / Policy / Audit"]
    AUDIT --> STORE["Forge SQL / Object Store"]
```

最终形成的业务闭环：

**JSM Ticket → Problem Creation → Dynamic Investigation → Evidence Collection → Problem Correlation → Root Cause Hypotheses → Solution Planning → Approval & Execution → Resolution Validation → Knowledge Feedback**

其中：

- **Customer Service Intelligence** 是完整产品。
- **Problem Resolution Engine** 是核心业务协调子系统。
- **Hybrid Wiki-RAG** 是共享知识和证据基础设施。
- **Agent Capabilities** 是动态调查和分析能力。
- **Rovo** 是用户侧 Agent 交互入口之一。
- **Atlassian Forge** 是应用运行和生态集成平台。
- **Jira / JSM / Confluence / Bitbucket** 是业务数据来源和业务操作目标。

产品最终要实现的不是“让 AI 帮客服回答问题”，而是：

让系统能够围绕一个客户问题持续调查、收集证据、建立关联、验证假设、推动修复，并将经过验证的结果沉淀为组织知识。
