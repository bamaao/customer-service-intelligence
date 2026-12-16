# Customer Service Intelligence

## Customer Service and Customer Success Intelligence System

**Product Requirements & System Architecture Specification**  
**Version**: v2.0  
**Status**: Overall product proposal  
**Target platform**: Atlassian Forge  
**Core business engine**: Problem Resolution Engine (PRE)

---

## Document Notes

This document defines the product positioning, business requirements, functional architecture, core business processes, system architecture, data model, integration approach, security mechanisms, deployment plan, and evolution roadmap of Customer Service Intelligence.

This version brings the **Problem Resolution Engine (PRE)** into the overall product architecture and states explicitly that it is the core business subsystem.

The document distinguishes three layers:

- **Product capabilities**: which business problems the product solves, and what value it delivers to users.
- **Subsystem responsibilities**: what each module owns, what it does not own, and how the modules collaborate.
- **Technical design direction**: the recommended architecture and implementation mechanisms. Concrete Forge APIs, quotas, module capabilities, and version limits must be verified against the latest Atlassian documentation during detailed design and development.

This document is not a complete SRS for every subsystem. PRE, Hybrid Wiki-RAG, Atlassian Integration, and Agent Runtime & Orchestration still need their own technical specifications and detailed requirements.

---

# 1. Product Overview

## 1.1 Product Name

**Customer Service Intelligence (CSI) — Customer Service and Customer Success Intelligence System**

## 1.2 Product Positioning

Customer Service Intelligence is an enterprise customer-service and customer-success intelligence application built on the Atlassian ecosystem.

The system takes Jira Service Management (JSM) customer tickets as the business entry point. It brings together Jira, Confluence, Bitbucket, and other enterprise data sources. Through Hybrid Wiki-RAG, the Problem Resolution Engine, and AI agent capabilities, it helps customer support, technical support, engineering, and customer-success teams understand customer problems, discover related failures, locate possible root causes, form solutions, verify outcomes, and drive follow-up actions in business systems.

The product is not merely a ticket classifier, a knowledge-base Q&A tool, or a support chatbot. It is a customer-problem-centered **Problem-to-Resolution Intelligence System**.

## 1.3 Core Value Proposition

> Help support staff do more than handle tickets: understand the problem, locate the cause, and drive it to resolution.

The system builds a unified context and an evidence chain around the customer problem. It organizes information that is otherwise scattered across tickets, bugs, incidents, code changes, knowledge documents, and customer records into a traceable investigation and resolution process.

## 1.4 Core Product Capabilities

1. **Ticket Intelligence**: Understand ticket content and extract symptoms, classification, priority, and handling suggestions.
2. **Root Cause Analysis**: Form, compare, and verify candidate root causes from multi-source evidence.
3. **Knowledge Recommendation**: Recommend relevant knowledge, handling steps, and solutions from the problem context.
4. **Incident Correlation**: Relate similar tickets, historical incidents, bugs, and related changes.
5. **Customer Impact Analysis**: Analyze affected customers, products, versions, services, and business scope.
6. **SLA Risk Prediction**: Assess the risk that a ticket will breach its SLA, and raise an early warning.
7. **Problem Resolution Orchestration**: Through PRE, dynamically organize investigation tasks, evidence collection, analysis, validation, and business execution.

The first six are intelligence capabilities for business users. The seventh is the core business mechanism that organizes those capabilities into an end-to-end problem-resolution process.

## 1.5 Product Design Principles

- **Problem-centric**: Organize data, analysis, and workflow around the problem, not only around a single ticket.
- **Evidence-driven**: Conclusions must be traceable to evidence. Correlation is not causation.
- **Dynamic investigation**: The investigation plan adjusts as new evidence arrives. A fixed agent pipeline is not mandatory.
- **Human-governed**: High-impact business operations, customer communication, and formal knowledge publication are controlled by permissions and approval policy.
- **Source-permission-aware**: Respect the access permissions of source systems such as Jira, JSM, Confluence, and Bitbucket.
- **Auditable and recoverable**: Investigation state, evidence, hypotheses, decisions, and external operations are traceable and recoverable.
- **Atlassian-native**: Prefer Forge and extension capabilities officially supported by Atlassian.
- **Extensible**: Extend data sources and business domains through Connectors, Domain Packs, and pluggable retrieval components.

---

# 2. Product Goals and Scope

## 2.1 Product Goals

### G1: Improve ticket understanding and triage efficiency

Automatically extract the customer problem's symptoms, product, version, environment, error information, urgency, and customer impact, to assist classification, priority judgment, and assignment.

### G2: Shorten investigation time

Dynamically retrieve and correlate across tickets, incidents, bugs, PRs, commits, knowledge documents, and customer context, reducing the cost of manual information search.

### G3: Improve root-cause analysis quality

Build multiple candidate root causes from evidence. Record supporting evidence, contradicting evidence, evidence gaps, and confidence. Do not treat model inference as fact.

### G4: Drive a closed resolution loop

Extend investigation into solution planning, human approval, external-system operations, outcome validation, and knowledge feedback.

### G5: Improve customer experience and customer success

Identify customer impact scope, recurring failures, long-unresolved problems, and potential SLA risk, and give customer-support and customer-success teams decision support.

### G6: Accumulate reusable organizational knowledge

Turn verified problems, root causes, resolution steps, and outcomes into reviewed knowledge assets.

## 2.2 Target Users

| User role | Primary need | Primary capabilities |
| --- | --- | --- |
| Customer Support Agent | Understand and handle tickets quickly | Ticket Intelligence, Knowledge Recommendation |
| Technical Support Engineer | Investigate complex technical problems | PRE, RCA, Evidence Explorer |
| Support Lead | Manage queues, SLAs, and escalations | SLA Risk, Incident Correlation |
| Incident Manager | Manage cross-customer failures | Incident Intelligence, Customer Impact |
| Developer / Engineering | Locate bugs and related changes | Jira / Bitbucket Correlation, RCA |
| Customer Success Manager | Understand customer health and problem trends | Customer 360, Customer Impact |
| Knowledge Manager | Manage knowledge quality and lifecycle | Knowledge Intelligence |
| Administrator | Manage integrations, permissions, and policy | Admin Console, Audit & Governance |

## 2.3 Product Scope

### In Scope

- JSM ticket understanding, classification, summarization, and risk analysis.
- Correlation of similar tickets, bugs, incidents, PRs, commits, and knowledge documents.
- Construction of customer, product, version, service, and component context.
- Hybrid Wiki-RAG knowledge retrieval and evidence management.
- PRE dynamic problem investigation and state management.
- Candidate root-cause analysis, solution planning, and outcome validation.
- Controlled business operations in Jira, JSM, and Confluence.
- Customer impact analysis and SLA risk identification.
- Outcome feedback and knowledge accumulation.
- Audit, permission filtering, and human approval.

### Out of Scope (initial phase)

- Replacing JSM's native ticket management and SLA engine.
- Unauthorized automatic modification of production, or direct execution of production fixes.
- Automatically treating model-generated inferences as a confirmed root cause.
- Bypassing source-system permissions to build a knowledge index visible to everyone.
- Promising high-accuracy SLA prediction before data and an evaluation baseline exist.
- Fully autonomously sending high-risk or unreviewed technical conclusions to customers.
- Defining PRE as a general-purpose enterprise problem-resolution platform. Generalization belongs to a later product evolution.

---

# 3. Overall Functional Architecture

## 3.1 Functional Architecture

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

## 3.2 Functional Module Descriptions

### 3.2.1 Service Workspace

Provides a unified work entry point for customer-support and technical-support staff.

Primary capabilities:

- Ticket queues and filters.
- Ticket detail and an intelligence analysis panel.
- Current investigation progress.
- Display of evidence and related entities.
- Candidate root causes and resolution suggestions.
- Entry points for approval and business operations.
- Customer-impact and SLA-risk alerts.

### 3.2.2 Customer Intelligence

Builds a unified business context around the customer.

Primary capabilities:

- Customer 360.
- Association of customer organizations and contacts.
- Customer subscription, product, service, and version information.
- Customer ticket history.
- Customer incident impact records.
- Customer problem trends.
- Customer impact level and business importance.

Which customer data is available, and to what extent, depends on authorized data connections and source-system permissions.

### 3.2.3 Ticket Intelligence

Produces a structured understanding of a JSM ticket.

Primary capabilities:

- Ticket summary.
- Intent and problem-type recognition.
- Extraction of symptoms, error codes, product, version, and environment.
- Priority suggestion.
- Ticket classification and routing suggestion.
- Retrieval of similar historical tickets.
- Knowledge recommendation.
- Extraction of SLA-risk features.

Ticket Intelligence owns understanding and decision support at the level of a single ticket. Cross-ticket investigation and the resolution process are owned by PRE.

### 3.2.4 Incident Intelligence

Analyzes relationships among multiple tickets and technical events.

Primary capabilities:

- Clustering of similar tickets.
- Association of incidents with tickets.
- Association of bugs with incidents.
- Association of product components and versions.
- Identification of affected customers.
- Identification of recurring problems.
- Incident timeline.
- Retrieval of historical failures and fix records.

Incident Intelligence provides correlation analysis. It does not independently own the full problem-resolution state machine.

### 3.2.5 Knowledge Intelligence

Owns ingestion, compilation, quality management, and the lifecycle of knowledge assets.

Primary capabilities:

- Ingestion of Confluence pages and other authorized material.
- Document parsing and structuring.
- Entity and claim extraction.
- Evidence creation and provenance.
- Knowledge quality assessment.
- Identification of stale knowledge.
- Knowledge-draft generation.
- Human review and publication.
- Feedback of handling outcomes.

### 3.2.6 Analytics & Reports

Provides customer-support operations and problem-trend analysis.

Primary capabilities:

- Ticket volume, type, and trends.
- First-response and resolution-time analysis.
- SLA risk and breach status.
- Recurring problems and high-frequency failures.
- Customer-impact statistics.
- Distribution of root-cause categories.
- Analysis of knowledge usage and solution effectiveness.

### 3.2.7 Agent Workspace

Provides a natural-language interaction entry point for customer-support and technical-support staff.

Primary capabilities:

- Query customer and ticket context.
- Start a problem investigation.
- View investigation progress and evidence.
- Follow up on candidate root causes.
- Request generation of a solution.
- Request creation of a bug or a knowledge draft.
- Approve operations waiting to execute.

Rovo can serve as an agent interaction entry point inside the Atlassian ecosystem. The concrete integration between Rovo and PRE must follow the Agent, Action, and Forge extension interfaces that are actually available. Do not assume Rovo is a general model API that can be called arbitrarily.

---

# 4. Problem Resolution Engine (Core Business Engine)

## 4.1 Positioning

**The Problem Resolution Engine (PRE) is the core business subsystem of Customer Service Intelligence. It turns a customer ticket into a stateful, traceable, recoverable investigation and resolution process.**

PRE starts from a JSM ticket or another authorized problem entry point. It dynamically organizes problem understanding, context building, evidence collection, problem correlation, root-cause analysis, solution planning, outcome validation, and business-workflow execution.

PRE is not a single agent, and it is not a fixed workflow. It is a business coordination system made of persistent business state, dynamic task planning, capability invocation, policy control, and audit.

## 4.2 Core Responsibilities

1. Create and maintain a Problem.
2. Parse the problem description and form structured symptoms.
3. Build customer, product, version, service, and history context.
4. Dynamically plan investigation tasks from evidence gaps.
5. Invoke retrieval, correlation, analysis, and external-system connectors.
6. Maintain Evidence, Hypothesis, and Relationship.
7. Organize comparison and verification of candidate root causes.
8. Form a solution and an execution plan.
9. Execute business operations, or request approval, according to authorization policy.
10. Validate the resolution outcome and maintain the problem lifecycle.
11. Feed confirmed outcomes back to the knowledge system.

## 4.3 Internal Modules

| Module | Responsibility | Primary inputs | Primary outputs |
| --- | --- | --- | --- |
| Problem Understanding | Understand the problem and extract symptoms | JSM ticket, user supplements | Problem, Symptom |
| Context Builder | Assemble business context | Customer, Product, Ticket | Problem Context |
| Investigation Planner | Plan and adjust investigation tasks | Problem, Evidence Gap | Investigation Plan |
| Evidence Retrieval | Retrieve knowledge and evidence | Query, Context, Permission | Evidence |
| Problem Correlation | Identify entity relationships | Entities, Evidence | Relationships |
| Root Cause Analyzer | Build and compare candidate root causes | Evidence, Relationships | Hypotheses |
| Solution Planner | Form a solution | Hypotheses, Constraints | Resolution Plan |
| Resolution Validator | Validate resolution effectiveness | Plan, Test, Monitoring, Customer Feedback | Validation |
| Workflow Executor | Execute business operations | Approved Action | Action Result |
| Knowledge Feedback | Persist verified outcomes | Resolution, Validation | Knowledge Draft / Update |
| State & Audit Manager | Manage state, events, and audit | All business activity | State, Audit Events |

## 4.4 Dynamic Investigation Mechanism

PRE must not use a fixed "Agent A → Agent B → Agent C" pipeline. It must use **Evidence-driven Dynamic Investigation**.

Basic loop:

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

### 4.4.1 Investigation Task Planning

Each investigation round produces tasks from:

- The current Problem description.
- Known Symptoms.
- Existing Entities and Relationships.
- Evidence already collected.
- Current Hypotheses.
- Evidence Gaps.
- Task priority, cost, and available permissions.
- Maximum investigation depth, concurrency, and time budget.

Task types may include:

- Search similar tickets.
- Query related bugs.
- Find historical incidents.
- Retrieve Confluence runbooks.
- Find related PRs and commits.
- Query product version and component information.
- Query deployment or change records (only if the corresponding data source is connected).
- Ask the user for additional logs or reproduction steps.
- Ask the engineering team to verify a hypothesis.

### 4.4.2 Task Execution Strategy

- Independent retrieval tasks may run in parallel.
- Dependent tasks are supported, for example finding a bug before looking up related PRs.
- Conditional branches are supported, for example preferring an existing incident when one is found.
- Task timeout, retry, cancellation, and human takeover are supported.
- Result deduplication and source verification are supported.
- Re-planning from new evidence is supported.
- High-cost or high-risk operations have a budget and an approval gate.

### 4.4.3 Investigation Stop Conditions

Investigation cannot loop without bound. Policy controls it:

- The minimum evidence requirement has been met.
- The main hypotheses have sufficient verification results.
- Critical evidence cannot be obtained further.
- A time, cost, or task-count limit has been reached.
- A human must supply additional information.
- A person with the corresponding permission must perform an operation.
- The problem is resolved, or it has been merged into an existing Problem.

Stopping the investigation does not mean the problem is solved. The system must distinguish "investigation ended," "waiting for a human," "solution executed," and "problem verified as resolved."

## 4.5 Distinguishing Problem, Evidence, and Hypothesis

### Problem

A business problem that must be investigated and resolved. One Problem may be associated with multiple JSM tickets, bugs, incidents, and customers.

### Symptom

A phenomenon observed by a customer or a system, for example API timeout, HTTP 5xx, or order-submission failure.

### Evidence

A traceable fact or observation record. Each Evidence item must include at least:

- Evidence ID.
- Evidence Type.
- Source System.
- Source Object ID.
- Source URL or other locatable information.
- A summary of the original content, or a structured value.
- Timestamp.
- Collection time.
- Source permission context.
- Credibility or validation status.
- Relationship to the Problem and to Hypotheses.

### Hypothesis

A candidate root cause or explanation. It is not a fact. It must include at least:

- Hypothesis ID.
- Description.
- Impact scope.
- Supporting evidence.
- Contradicting evidence.
- Unresolved evidence gaps.
- Reasoning basis.
- Confidence level and an explanation of it.
- Status: Proposed, Under Investigation, Supported, Rejected, Confirmed.

**A Confirmed Root Cause requires an explicit verification basis and a confirming party. It cannot be decided by model confidence alone.**

## 4.6 Problem Correlation and Causal Analysis

PRE must distinguish:

- **Similarity**: symptoms or content are similar.
- **Correlation**: two entities are associated statistically or in time.
- **Dependency**: a business or technical dependency.
- **Affected By**: one entity may be affected by another.
- **Caused By**: a causal relationship confirmed with sufficient basis.
- **Fixed By**: a change verified as the fix.

An entity association can be an investigation lead. It must not be automatically promoted to a causal conclusion.

## 4.7 Solution Planning and Validation

A resolution plan may include:

- Recommended actions.
- Target system or component.
- Preconditions.
- Operation steps.
- Risks and a rollback plan.
- Executing role.
- Approval requirements.
- Validation criteria.
- Expected outcome.

The validation method depends on the problem type:

- Automated test results.
- Monitoring metrics and error rates.
- Logs or trace data.
- Customer confirmation.
- Support-team confirmation.
- Incident status.
- Recurrence of related tickets.

Validation results are at least:

- Not Started.
- In Progress.
- Passed.
- Failed.
- Inconclusive.
- Requires Human Review.

The system must support reopening the investigation after validation fails, rather than closing the Problem directly.

## 4.8 Business Operation Execution

The Workflow Executor submits approved business actions to external systems.

Typical operations:

| Operation | Default policy |
| --- | --- |
| Search tickets, bugs, and incidents | Automatic read, constrained by source permissions |
| Generate correlation suggestions | Generate automatically and show the basis |
| Link an existing bug | Automatic or human confirmation, per tenant policy |
| Create a new bug | Create after a duplicate check; human confirmation may be required |
| Update a JSM internal note | Execute according to permission and policy |
| Change ticket status or priority | Controlled execution |
| Send a reply to the customer | Human confirmation by default |
| Create a Confluence knowledge draft | A Draft may be created automatically |
| Publish formal knowledge | Must satisfy the review policy |
| Modify a production system | Outside the default automatic-execution scope; must be controlled by an external authorization process |

The executor must support idempotency keys, duplicate-operation detection, execution-result recording, and failure recovery.

---

# 5. Core Business Processes

## 5.1 Typical Scenario

A customer submits a ticket:

> After upgrading to version 3.2.1, some API requests time out, and order submission fails.

## 5.2 End-to-End Flow

### Stage 1: Ticket intake and problem creation

1. JSM creates a ticket.
2. A Forge event, or another supported trigger, notifies the app.
3. The system reads ticket data within the current authorization scope.
4. Ticket Intelligence extracts symptoms, product, version, environment, and error information.
5. PRE creates a Problem and links the original ticket.

### Stage 2: Context building

PRE assembles:

- Customer organization and service level.
- Product and version.
- Affected service or component.
- Current and historical tickets.
- Known bugs and incidents.
- Knowledge documents that can be accessed.

If a critical field is missing, PRE may generate a request for supplementary information rather than assume a value.

### Stage 3: Dynamic evidence collection

PRE plans tasks from the current problem:

1. Search similar tickets.
2. Find bugs related to the same version.
3. Retrieve historical incidents.
4. Find knowledge documents related to the API gateway.
5. Query related PRs and commits.
6. Query deployment and change records when those data sources are available.

Every result must store its source, time, permission context, and locatable information.

### Stage 4: Problem correlation

Build problem relationships:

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

These relationships are associations awaiting analysis. They do not prove that PR-502 caused the failure.

### Stage 5: Root-cause hypotheses

Example:

| Candidate cause | Supporting evidence | Contradicting evidence or gaps | Current status |
| --- | --- | --- | --- |
| API Gateway connection-pool misconfiguration | Related code change; historically similar problems | No runtime-metric proof | Under Investigation |
| Database response latency | Some timeout logs | No database exception records | Proposed |
| Network-path anomaly | Some customer reports | Other requests behave normally | Proposed |

PRE schedules follow-up investigation from the evidence gaps.

### Stage 6: Solution planning

The system may suggest:

- Check the API Gateway connection-pool configuration.
- Compare configuration and code differences between 3.2.0 and 3.2.1.
- Reproduce the issue in a test environment.
- Have the engineering team evaluate a rollback or a fix.

Suggestions must state the risk, the executor, and the validation criteria.

### Stage 7: Business execution

After authorization:

- Link an existing Jira bug, or create a new bug.
- Link related JSM tickets to the same Problem or Incident.
- Update the ticket's internal note.
- Generate a Confluence incident-knowledge draft.
- Hand replies that need customer confirmation to support staff for review.

### Stage 8: Resolution validation

Judge whether the problem is resolved from tests, monitoring, logs, and customer feedback.

If validation fails, PRE reopens the investigation and updates evidence and hypotheses.

### Stage 9: Knowledge feedback

After the problem is confirmed:

- Form a final problem summary.
- Record the confirmed root cause and the evidence.
- Record the effective resolution steps.
- Record the applicable versions and impact scope.
- Generate a knowledge draft.
- After review, publish it to Confluence or the knowledge index.

## 5.3 Multi-ticket merge and duplicate-problem governance

Multiple customers may report the same failure. The system should support:

- Similar-Problem detection.
- Linking multiple tickets to one Problem.
- Aggregation of multi-customer impact scope.
- Reuse of an existing bug or incident.
- Prevention of duplicate bug creation.
- Retention of conflicting evidence and differences across environments.
- Audit of Problem merge and split.

A merge must not rely on text similarity alone. It should combine product, version, component, time window, error features, and a human-confirmation policy.

---

# 6. Hybrid Wiki-RAG Knowledge Engine

## 6.1 Positioning

Hybrid Wiki-RAG is the shared knowledge infrastructure of Customer Service Intelligence. It provides unified knowledge retrieval, entity discovery, and evidence acquisition for PRE, Ticket Intelligence, Incident Intelligence, and Agent Workspace.

It does not coordinate the full problem-resolution process. PRE uses it to collect evidence, discover knowledge, and support root-cause analysis.

## 6.2 Data Sources

Initial priority sources:

- Confluence pages.
- Jira issues.
- JSM requests / incidents.
- Bitbucket pull requests.
- Bitbucket commits (depending on integration capability and authorization).
- Support documents uploaded by users.
- External knowledge sources connected under authorization.

Later extensions may include deployment records, monitoring, logs, alerts, and product telemetry.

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

Recognize:

- Customer.
- Product.
- Product Version.
- Service.
- Component.
- Ticket.
- Bug.
- Incident.
- Pull Request.
- Commit.
- Release.
- Runbook.
- Error Code.

### 6.3.2 Claim Extraction

Express knowledge in documents as traceable claims, for example:

- A given version contains a specific bug.
- A given service depends on a given component.
- A given failure presents as a specific error code.
- A given procedure can mitigate a specific symptom.
- A given PR fixed a given bug.

Every claim must retain its source and an evidence snippet. A claim extracted by a model must not automatically be treated as a verified fact.

### 6.3.3 Evidence Linking

Associate a claim with a source document, passage, ticket, code change, or another locatable object.

### 6.3.4 Domain Ontology

The initial Customer Service Domain Ontology includes:

- Customer.
- Product.
- Version.
- Service.
- Component.
- Problem.
- Symptom.
- Ticket.
- Incident.
- Bug.
- Change.
- PullRequest.
- Commit.
- Runbook.
- Resolution.
- Evidence.

## 6.4 Hybrid Retrieval

Retrieval strategy composition:

1. Keyword / BM25 Retrieval.
2. Vector Retrieval.
3. Entity-based Retrieval.
4. Relationship / Graph Traversal.
5. Metadata Filtering.
6. Permission Filtering.
7. Candidate Fusion.
8. Reranking.
9. Evidence Validation.

Recommended logic:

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

The concrete algorithms, embedding model, vector database, and graph-store choices belong to later technical design. This product document does not preset them as decided.

## 6.5 Knowledge Lifecycle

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

## 6.6 Permissions and Derived Knowledge

Knowledge compilation must not break source-system permissions.

- Every source object stores its source system and permission context.
- Claims and evidence store their source dependencies.
- Derived knowledge produced from multiple restricted sources must compute a visibility scope.
- Retrieval, graph traversal, cache, display, and export all require a permission check.
- Permission changes, source-object deletion, and connector failure must trigger index update or invalidation.

Compiling Confluence or Jira content into a unified knowledge base must not give information to a user who could not access it in the source.

---

# 7. Agent Architecture

## 7.1 Positioning

An agent is an intelligent execution capability that PRE or the user-interaction layer can call. It is not the sole store of business state, and it is not the workflow control center of the whole product.

## 7.2 Agent Capabilities

The following capabilities may be configured according to actual need:

| Agent capability | Primary responsibility |
| --- | --- |
| Ticket Analysis Agent | Ticket understanding and symptom extraction |
| Knowledge Research Agent | Knowledge retrieval and evidence organization |
| Incident Analysis Agent | Incident correlation and impact analysis |
| Code Analysis Agent | Analysis of PRs, commits, and code changes |
| Root Cause Analysis Agent | Candidate root-cause reasoning |
| Solution Planning Agent | Solution planning |
| Customer Communication Agent | Customer-reply drafts |
| Knowledge Curation Agent | Knowledge drafts and knowledge-quality checks |

These are capability boundaries. They do not require eight always-deployed independent agents. They may be implemented by one or more agents, model calls, or deterministic services.

## 7.3 Relationship between PRE and Agents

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

PRE owns:

- Business state.
- The investigation plan.
- Task dependencies.
- Execution policy.
- Result validation.
- Business approval.
- Operation idempotency.
- Audit and recovery.

Agents own:

- Understanding and reasoning.
- Retrieval tasks.
- Information extraction.
- Evidence analysis.
- Suggestion generation.
- Execution of specified tasks within authorized tools.

## 7.4 Role of Rovo

Rovo can provide the user-facing agent interaction and capability entry point inside the Atlassian ecosystem.

CSI should collaborate with Rovo through supported Rovo agents, Forge extension points, and app actions.

Detailed design must verify:

- Available Rovo agent configuration and invocation methods.
- How Forge Actions are exposed and authorized.
- How context is passed.
- How user identity and permissions are passed.
- Result return and error handling.
- Applicable product plans, limits, and quotas.

Rovo must not be treated as an arbitrarily programmable general LLM endpoint, and PRE's persistent state must not depend on Rovo conversation history.

---

# 8. Atlassian Forge Platform Architecture

## 8.1 Platform Positioning

Atlassian Forge is the product's primary application host and the integration platform for the Atlassian ecosystem.

Recommended responsibility split:

| Forge / Atlassian capability | Product responsibility |
| --- | --- |
| Forge UI / Custom UI | Ticket panels, workspace, admin UI |
| Forge Functions / Resolvers | UI request handling, lightweight business logic, authorized API calls |
| Forge Events / Triggers | Handle supported event triggers |
| Forge Containers | Host processing services that need to run in a container (within platform limits) |
| Forge SQL | Structured business data, state, and metadata |
| Forge Object Store | Persistence of files, objects, and larger content |
| Rovo | User-facing agent interaction |
| Jira / JSM APIs | Ticket and project business data |
| Confluence APIs | Knowledge-document read and write |
| Bitbucket APIs | Code-collaboration data such as PRs and commits |

This is a target responsibility map. It does not mean every capability applies to every Forge product plan or runtime scenario. Concrete modules and APIs must be checked against the latest official documentation before implementation.

## 8.2 Recommended Logical Architecture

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

Suitable for:

- UI resolvers.
- Lightweight business logic.
- User-identity context handling.
- Atlassian API calls.
- Event entry points and task triggers.
- Lightweight data validation.

A long-running, multi-stage investigation that needs complex recovery should not be implemented entirely as a single Function invocation.

## 8.4 Forge Containers

They may host containerized knowledge processing, retrieval, or business services, but they must obey the actual runtime constraints of Forge Containers.

Important principles:

- Design the container as a stateless service.
- Do not persist business data on the container's local filesystem.
- Do not assume a container is equivalent to a long-running general Kubernetes node.
- Business state, task state, and results must be stored in persistent storage.
- Long tasks must be split into recoverable steps and combined with the asynchronous or event mechanisms the platform supports.

## 8.5 Forge SQL

Recommended for:

- Problem and Investigation state.
- Evidence metadata.
- Hypothesis and Relationship.
- Task and dependency relationships.
- Workflow Execution.
- Approval.
- Audit Event.
- Tenant configuration and policy.

Forge SQL must not be treated, without verification, as a complete vector database or graph database. The initial design may use relational metadata, an externalized retrieval adapter, and a replaceable index.

## 8.6 Forge Object Store

Recommended for:

- Normalized document objects.
- Larger parse results.
- Original attachments or derived files (when permission and retention policy allow).
- Knowledge-compilation artifacts.
- Large investigation reports.

Object lifecycle, access control, deletion, and versioning policy must be defined.

## 8.7 External Service Extension

When native Forge capabilities cannot meet retrieval scale, data processing, or compute needs, a controlled service adapter may connect external services, for example:

- PostgreSQL.
- A dedicated vector-retrieval service.
- A search engine.
- A graph data service.
- A model service.
- Log, monitoring, and deployment platforms.

External services are not a default premise. The decision should be based on scale, cost, data residency, compliance, and Forge limits.

---

# 9. Data Architecture

## 9.1 Data Layers

| Layer | Content | Typical storage |
| --- | --- | --- |
| Source Layer | Original objects from Jira, JSM, Confluence, and Bitbucket | Source systems |
| Normalized Object Layer | Normalized objects and documents | Object Store / SQL |
| Knowledge Layer | Entity, Claim, Evidence, Relationship | SQL / extensible knowledge store |
| Index Layer | Keyword, vector, and entity indexes | Forge-native capability or an external index |
| Problem Runtime Layer | Problem, Investigation, Task, Hypothesis | SQL |
| Workflow Layer | Action, Approval, Execution | SQL |
| Interaction Layer | User requests and agent-interaction summaries | Stored under a retention policy |
| Audit Layer | Operation, decision, permission, and execution records | SQL / audit store |

## 9.2 Core Entity Model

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

## 9.3 Core Data Objects

### Problem

| Field | Description |
| --- | --- |
| problem_id | Internal unique ID |
| tenant_id | Tenant ID |
| title | Problem title |
| description | Problem description |
| status | Problem status |
| severity | Severity |
| problem_type | Problem type |
| primary_customer_id | Primary customer |
| product_id | Product |
| affected_versions | Affected versions |
| created_at | Created at |
| updated_at | Updated at |
| resolved_at | Resolved at |

### Investigation

| Field | Description |
| --- | --- |
| investigation_id | Investigation ID |
| problem_id | Parent Problem |
| status | Investigation status |
| plan_version | Current plan version |
| objective | Investigation objective |
| budget | Task, time, or cost budget |
| started_at | Started at |
| completed_at | Completed at |

### Investigation Task

| Field | Description |
| --- | --- |
| task_id | Task ID |
| investigation_id | Investigation ID |
| task_type | Task type |
| input_ref | Input reference |
| dependency_ids | Dependent tasks |
| status | Status |
| assigned_capability | Agent or service capability |
| retry_count | Retry count |
| idempotency_key | Idempotency key |
| result_ref | Result reference |

### Evidence

| Field | Description |
| --- | --- |
| evidence_id | Evidence ID |
| problem_id | Related Problem |
| source_system | Source system |
| source_object_id | Source object ID |
| source_locator | Source locator |
| evidence_type | Evidence type |
| content_ref | Content reference |
| observed_at | Time of the event the evidence describes |
| collected_at | Collection time |
| permission_context | Permission context |
| validation_status | Validation status |

### Hypothesis

| Field | Description |
| --- | --- |
| hypothesis_id | Hypothesis ID |
| problem_id | Related Problem |
| description | Candidate root-cause description |
| status | Hypothesis status |
| supporting_evidence_ids | Supporting evidence |
| contradicting_evidence_ids | Contradicting evidence |
| confidence | Confidence score or level |
| rationale | Reasoning notes |
| confirmed_by | Confirming party |
| confirmed_at | Confirmation time |

### Relationship

| Field | Description |
| --- | --- |
| relationship_id | Relationship ID |
| source_entity | Source entity |
| target_entity | Target entity |
| relationship_type | Relationship type |
| evidence_ids | Basis of the relationship |
| confidence | Association confidence |
| status | Proposed / Verified / Rejected |

### Resolution Plan

| Field | Description |
| --- | --- |
| plan_id | Plan ID |
| problem_id | Related Problem |
| hypothesis_id | Target hypothesis |
| actions | Operation steps |
| risk | Risk |
| rollback_plan | Rollback plan |
| approval_policy | Approval policy |
| validation_criteria | Validation criteria |
| status | Plan status |

### Workflow Execution

| Field | Description |
| --- | --- |
| execution_id | Execution ID |
| problem_id | Related Problem |
| action_type | External business action |
| target_system | Target system |
| target_object_id | Target object |
| idempotency_key | Idempotency key |
| requested_by | Requesting party |
| approved_by | Approving party |
| status | Execution status |
| result | Execution result |
| executed_at | Execution time |

The above is a logical data model. Field types, indexes, foreign-key policy, version migration, and retention policy are determined in the detailed data-architecture design.

## 9.4 Multi-tenant Model

Every internal business record must have an explicit tenant boundary.

At minimum:

- tenant_id.
- Atlassian site / installation identifier.
- Source-system identifier.
- Source object ID.
- User identity and permission context.
- Data retention and deletion policy.

Cross-tenant data access is forbidden by default, unless there is an explicit product design, user authorization, and compliance basis.

---

# 10. Problem Lifecycle and State Management

## 10.1 Problem Status

Problem status and Investigation status should be managed separately.

Problem status:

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

| Status | Meaning |
| --- | --- |
| Open | The problem has been created and formal investigation has not started |
| Investigating | Evidence is being collected and analyzed |
| AwaitingInformation | Waiting for the customer or an internal team to supply information |
| AwaitingApproval | Waiting for approval of a business operation |
| InResolution | A solution is being executed |
| Validation | The resolution outcome is being validated |
| Resolved | Resolution has been confirmed |
| Reopened | Reopened after recurrence or failed validation |
| Closed | The process is closed |

## 10.2 Investigation Status

- Planned.
- Running.
- Partially Completed.
- Blocked.
- Awaiting Human Input.
- Completed.
- Failed.
- Cancelled.

## 10.3 State Consistency

- Problem is the master status of the business problem.
- Investigation is one or more investigation activities.
- Task is an executable unit of work inside an investigation.
- Workflow Execution is the record of an operation against an external system.
- Validation is the evidence record of resolution effectiveness.

A single agent session state must not stand in for these business states.

---

# 11. Atlassian Integration Architecture

## 11.1 Jira Service Management

Primary reads:

- Request / Issue.
- Description.
- Comments.
- Request Type.
- Priority.
- Status.
- Customer / Reporter.
- SLA information (subject to authorization and API availability).
- Attachments (subject to access control).

Primary writes:

- Internal Comment.
- Customer Reply.
- Issue Field Update.
- Status Transition.
- Link / Relationship (using supported APIs).

## 11.2 Jira

Primary reads:

- Bug.
- Task.
- Epic.
- Component.
- Version.
- Issue Link.
- Status.
- Labels.
- Fix Version.
- Related development information.

Primary writes:

- Create a bug.
- Update a bug.
- Link issues.
- Add an investigation record.
- Update handling status.

Before creating a bug, run duplicate-problem detection and record the basis for creation.

## 11.3 Confluence

Primary reads:

- Incident runbooks.
- Technical design documents.
- FAQ.
- Known issues.
- Historical postmortems.
- Product and component documentation.

Primary writes:

- Incident-knowledge drafts.
- Drafts of verified solutions.
- Suggestions to update stale knowledge.
- Knowledge records that link problems and evidence.

Formal publication must follow space permissions and the knowledge-review policy.

## 11.4 Bitbucket

Primary reads:

- Pull Request.
- Commit metadata.
- PR description and status.
- Linked Jira issues (if present).
- Changed-file list and other authorized information.

Code-level RCA additionally requires:

1. A link between the Jira bug and the PR / commit.
2. A mapping from files changed in the PR to code modules.
3. A mapping from product components to code modules.
4. A mapping from release / deployment to the PR.
5. A correlation between failure time and change rollout time.
6. A correlation between historical failures and the fixing PR.

Discovering that a bug is linked to a PR does not prove that the PR caused the current failure.

## 11.5 Connector Design Principles

- Each connector declares the objects and operations it supports.
- Read permission and write permission are separated.
- Error codes and retry policy are unified.
- Source object IDs and links are stored.
- Pagination, rate limiting, and incremental sync are supported.
- Write operations use an idempotency key or an equivalent deduplication mechanism.
- The application must not widen the user's permissions.
- A connector failure must not silently drop critical evidence.

---

# 12. Security, Permission & Governance

## 12.1 Security Principles

- Least Privilege.
- User-context-aware Access.
- Source Permission Preservation.
- Explicit Action Authorization.
- Human Approval for High-impact Actions.
- Complete Audit Trail.
- Tenant Isolation.

## 12.2 Permission Chain

Permissions must run through:

1. Source data collection.
2. Document parsing.
3. Derivation of Entity / Claim / Evidence.
4. Index construction.
5. Retrieval and graph traversal.
6. Agent context.
7. Cache.
8. UI display.
9. Export.
10. External business operations.

## 12.3 Action Risk Levels

| Level | Type | Example | Suggested control |
| --- | --- | --- | --- |
| L0 | Read | Query tickets, read documents | Check user and app permissions |
| L1 | Analyze | Summary, classification, root-cause suggestion | Persist the basis of the analysis |
| L2 | Draft | Reply draft, knowledge draft | User review |
| L3 | Business Write | Create a bug, update a ticket, link objects | Policy authorization or approval |
| L4 | High Impact | Send a high-risk conclusion externally, or change critical business state | Strong approval or an external control process |

## 12.4 Audit Events

Record at least:

- User or agent identity.
- Tenant and source system.
- Problem / Investigation / Task ID.
- Evidence references used.
- Suggestions generated by a model or a rule.
- Approval requests and approval results.
- External operation requests.
- External operation results.
- Timestamps.
- Failure and retry records.

Audit logs must not indiscriminately copy sensitive source data into a store with looser permissions.

---

# 13. Forge UI Architecture

## 13.1 UI Entry Points

| UI entry | Target users | Primary functions |
| --- | --- | --- |
| JSM Issue Panel | Support agents, technical support | Ticket Intelligence, PRE investigation panel |
| JSM Queue / Project View | Support Lead | Queue analysis, SLA risk |
| Jira Issue Panel | Developers | Bug-to-Problem association, evidence summary |
| Confluence Extension / Macro | Knowledge managers | Knowledge drafts, evidence and problem links |
| Service Workspace | Support teams | Problem investigation and customer view |
| Admin Console | Administrators | Connectors, permissions, policy, and configuration |
| Rovo Agent | All authorized users | Natural-language interaction and operation entry |

The concrete Forge UI modules must be validated against the modules and product contexts Atlassian currently supports.

## 13.2 JSM Ticket Intelligence Panel

Suggested contents:

- Ticket Summary.
- Problem Classification.
- Extracted Symptoms.
- Customer Context.
- Similar Tickets.
- Related Incidents / Bugs.
- Recommended Knowledge.
- SLA Risk.
- Start / View Investigation.

## 13.3 Problem Resolution Workspace

This is the primary interaction surface for PRE.

Suggested regions:

1. **Problem Overview**: problem summary, status, and impact scope.
2. **Investigation Timeline**: investigation process and task status.
3. **Evidence Explorer**: evidence list, source, time, and permissions.
4. **Relationship Graph**: relationships among tickets, bugs, incidents, PRs, and other entities.
5. **Hypothesis Board**: candidate root causes, with supporting and contradicting evidence.
6. **Resolution Plan**: troubleshooting and fix suggestions.
7. **Validation Panel**: validation criteria and results.
8. **Action Center**: operations pending approval and operations already executed.
9. **Audit Trail**: investigation and operation records.

## 13.4 Customer 360

Suggested display:

- Basic customer information.
- Products and services.
- Customer ticket history.
- Currently unresolved Problems.
- Related incidents.
- SLA and response status.
- Recurring-problem trends.
- Customer impact and risk alerts.

---

# 14. API Architecture

The following are logical API groups. The actual protocol, paths, and authentication are decided in detailed design.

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

## 14.5 Common API Requirements

- Identity and tenant-context checks.
- Source-system permission checks.
- Request idempotency.
- Pagination and filtering.
- A unified error structure.
- Correlated trace IDs.
- Operation audit.
- Rate limiting.
- Status queries for asynchronous tasks.
- A version-compatibility policy.

---

# 15. SLA Risk Prediction

## 15.1 Product Positioning

SLA Risk Prediction identifies the risk that a ticket may not be completed within its SLA, so a Support Lead can intervene early.

It is a Ticket / Service Intelligence capability. It can supply priority and investigation-deadline information to PRE. It does not replace JSM's native SLA clock and policy.

## 15.2 Possible Features

- Remaining SLA time.
- Current ticket status.
- Ticket priority.
- Problem type.
- Current queue load.
- Historical resolution time for similar problems.
- Whether the ticket is waiting on the customer.
- Whether it depends on the engineering team.
- Whether it is linked to a known incident.
- Customer tier and contractual service requirements (within the authorized scope).

## 15.3 Prediction Maturity

Initially, rules and a statistical baseline are enough:

- Remaining-SLA-time thresholds.
- How long a ticket has stayed in its current status.
- Historical resolution duration of similar tickets.
- Time spent waiting on an external team.

Once enough history exists, evaluate classifiers, survival analysis, or other predictive methods.

Reliable prediction metrics may be offered externally only after historical backtesting, calibration, and measurement of false-positive and false-negative rates.

---

# 16. Domain Pack Architecture

To support different support businesses and future domain expansion, use:

**Generic Intelligence Infrastructure + Customer Service Domain Pack**

A Domain Pack may contain:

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

A Domain Pack defines domain knowledge and policy. It must not carry the low-level state-management logic of the core execution engine.

---

# 17. Non-Functional Requirements

The following are target indicators. They must be measured and calibrated in a pilot. They are not verified platform commitments.

| Category | Target or requirement |
| --- | --- |
| Response performance | Ordinary UI queries stay interactive; complex investigations use asynchronous tasks |
| Recoverability | After a Function, Container, or Agent interruption, work resumes from persisted state |
| Idempotency | Retries must not create duplicate bugs or send duplicate customer replies |
| Traceability | Root-cause and resolution suggestions can be traced to evidence and its source |
| Permission security | All retrieval, derivation, and display obey source permissions |
| Extensibility | Connectors, Domain Packs, and index implementations are extensible |
| Observability | Tasks, model calls, retrieval, external APIs, and workflows all have traces |
| Maintainability | Subsystem responsibilities are clear, and the data model is versioned |
| Auditability | Critical business actions have a complete audit record |
| Cost control | Task budget, retrieval budget, model-call budget, and rate limits are supported |
| Explainability | Facts, inferences, hypotheses, and confirmed conclusions are distinguished |

---

# 18. Deployment Architecture

## 18.1 Initial Deployment Recommendation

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

## 18.2 Deployment Principles

- Forge Functions handle lightweight requests and event entry points.
- PRE state must be persisted. It must not depend on a single function execution or an agent session.
- Long tasks are split into recoverable task units.
- If Forge Containers are used, design them as stateless.
- Forge SQL stores structured state and relationship metadata.
- Object Store stores larger objects and processing artifacts.
- Retrieval indexes use a replaceable adapter.
- External services are introduced only when platform capability or business scale actually requires them.

## 18.3 Asynchrony and Recovery

Support is required for:

- Persisted task state.
- Lease / lock, or equivalent concurrency control.
- Retry and backoff.
- Timeouts.
- Idempotency keys.
- Dead-letter or failed-task management.
- Human recovery.
- Task cancellation.
- Runtime budget and maximum investigation depth.

The concrete queue, scheduler, and event mechanism must be an implementation Forge currently supports. Do not assume the platform provides an arbitrary long-running worker.

---

# 19. Product Roadmap

## Phase 1: Core Support Intelligence

Goal: establish the foundation of support intelligence.

- JSM integration.
- Ticket Intelligence.
- Similar Ticket Search.
- Confluence knowledge retrieval.
- Basic Customer Context.
- JSM ticket intelligence panel.
- Basic permissions and audit.

## Phase 2: Problem Resolution Engine Core

Goal: establish the core state and coordination capability of the resolution loop.

- Problem data model.
- Association of Problem and Ticket.
- Investigation state machine.
- Dynamic investigation-task planning.
- Evidence Store.
- Evidence Provenance.
- Basic Problem Correlation.
- Investigation timeline and human takeover.

## Phase 3: Root Cause & Resolution Intelligence

Goal: move from information aggregation to root-cause analysis and solution planning.

- Hypothesis model.
- Supporting and contradicting evidence.
- Jira bug correlation.
- Incident Correlation.
- Bitbucket PR / commit correlation.
- Solution Planner.
- Resolution Validation.
- Bug creation and linking policy.

## Phase 4: Workflow Automation & Knowledge Feedback

Goal: drive business operations and accumulate knowledge.

- Workflow Executor.
- Action Risk Policy.
- Approval mechanism.
- JSM updates and reply drafts.
- Jira bug creation and update.
- Confluence knowledge drafts.
- Resolution-outcome feedback.
- Stronger audit and idempotency.

## Phase 5: Customer Success Intelligence

Goal: extend from problem handling to customer operations.

- Customer 360.
- Customer Impact Analysis.
- SLA Risk Prediction.
- Recurring-problem trends.
- Customer risk and health analysis.
- Management reports.

## Phase 6: Intelligence Platform Extension

Goal: increase the generality of the platform.

- Domain Pack.
- More data-source connectors.
- External retrieval and graph capabilities.
- Richer agent capabilities.
- Configurable investigation policy.
- Extension across products and business domains.

---

# 20. Business Model

## 20.1 Target Customers

- SaaS companies that use Jira Service Management.
- Enterprise IT service-support teams.
- Technical-support teams for software products.
- Enterprises with complex customer tickets and cross-team incident handling.
- Atlassian ecosystem service providers and enterprise solution teams.

## 20.2 Value-based Pricing Direction

Possible directions:

- Subscription by agent / support seat.
- Tiers by ticket volume or Problem-investigation volume.
- An advanced RCA and Incident Intelligence package.
- A Customer Success Analytics package.
- Enterprise knowledge governance, audit, and integration capabilities.

The concrete billing unit should be validated against Atlassian Marketplace rules, model cost, and customer usage patterns.

## 20.3 Differentiation

| Traditional capability | Customer Service Intelligence |
| --- | --- |
| Ticket classification | Understand the ticket and create a Problem |
| Knowledge-base search | Evidence retrieval and source provenance |
| Similar-ticket recommendation | Correlation across tickets, incidents, bugs, and changes |
| AI reply suggestion | Generate a reviewable reply from investigation results |
| A one-shot RCA text | A stateful process of hypotheses, evidence, and validation |
| Automatic issue creation | Duplicate check, authorization, and audit |
| Close the ticket after resolution | Validate the outcome and feed knowledge back |

---

# 21. Risks and Key Architecture Decisions

## 21.1 Key Architecture Decisions

| ID | Decision | Reason |
| --- | --- | --- |
| ADR-001 | PRE is the core business subsystem, not a standalone agent | Persistent state, recovery, audit, and cross-module coordination are required |
| ADR-002 | Problem is a cross-ticket business object | One problem may relate to multiple customer tickets, bugs, and incidents |
| ADR-003 | Use evidence-driven dynamic investigation | Avoid a fixed pipeline and aimless agent calls |
| ADR-004 | Separate Evidence from Hypothesis | Prevent inference from being mistaken for fact |
| ADR-005 | Separate correlation from causation | Similarity or relatedness is not a root cause |
| ADR-006 | A solution must have a validation mechanism | Do not declare a problem solved merely because a suggestion was generated |
| ADR-007 | Business operations are policy-controlled | Prevent unauthorized external writes |
| ADR-008 | The knowledge system preserves source permissions | Prevent leakage through derived knowledge |
| ADR-009 | An agent is not the sole state store | Session context cannot replace business persistence |
| ADR-010 | Retrieval indexes are pluggable | Native Forge storage is not presumed to be a full vector or graph platform |

## 21.2 Major Risks

### Data-quality risk

Incomplete ticket content, missing version information, and bugs that are not linked to PRs will degrade root-cause analysis.

Response: structured requests for missing information, source-quality scoring, and evidence-gap management.

### Evidence mis-association risk

Text similarity can merge distinct problems incorrectly.

Response: multi-dimensional correlation features, confidence thresholds, human confirmation, and reversible associations.

### Root-cause hallucination risk

A model may misjudge a related change as the root cause of a failure.

Response: supporting and contradicting evidence, causal verification, a confirming party, and audit.

### Automated-operation risk

Incorrectly creating a bug, modifying a ticket, or sending a customer reply can have business impact.

Response: operation grading, approval, idempotency, a preview before execution, and audit.

### Permission-leakage risk

Knowledge compilation and retrieval may bypass source-system permissions.

Response: inherit source permissions, compute derived permissions, authorize at retrieval time, and sync permission changes.

### Forge platform-limit risk

Runtime, storage, API, event, network, and product-plan limits may constrain the implementation.

Response: verify official capabilities before development, and design asynchronous tasks and replaceable service boundaries.

### SLA-prediction risk

Without enough historical data, model predictions may be unreliable.

Response: start with a rule baseline, then train models; continuously evaluate false positives and false negatives.

---

# 22. Acceptance Criteria

## 22.1 Ticket Intelligence

- Can read JSM tickets within the authorized scope.
- Can extract core symptoms and structured fields.
- Can retrieve similar tickets and knowledge.
- Outputs can be located back to their source.

## 22.2 Problem Resolution Engine

- Can create a Problem from a ticket.
- Can associate multiple tickets with the same Problem.
- Can create and resume an Investigation.
- Can generate investigation tasks from evidence gaps.
- Can persist task dependencies and execution results.
- Can maintain Evidence, Hypothesis, and Relationship.
- Can distinguish a candidate root cause from a confirmed root cause.
- Can generate a solution and validation criteria.
- Can handle validation failure and re-investigation.
- Can record approval and execution results of business operations.
- Can trace the full investigation timeline.

## 22.3 Hybrid Wiki-RAG

- Can connect authorized knowledge sources.
- Can perform hybrid retrieval.
- Can return source and evidence locators.
- Can enforce source-permission filtering.
- Can handle knowledge updates and invalidation.

## 22.4 Workflow Execution

- Can check for duplicate bugs.
- Can create or link a Jira bug according to policy.
- Can update JSM objects within the authorized scope.
- Can create a Confluence knowledge draft.
- Write operations are idempotent and audited.
- High-risk operations follow the approval policy.

## 22.5 Customer Intelligence

- Can aggregate customer problem records within the authorized scope.
- Can identify affected customers.
- Can show customer problem history and trends.
- Can provide SLA risk information, and state the prediction basis and its limits.

---

# 23. Follow-on Subsystem Technical Specifications

After the overall product document is complete, engineering design should proceed in this order:

| Order | Document | Core content |
| --- | --- | --- |
| 1 | Problem Resolution Engine — System Architecture & Technical Specification | Problem Model, Investigation Planner, State Machine, Evidence Graph, RCA, Validation, Workflow Executor |
| 2 | Hybrid Wiki-RAG — System Architecture & Technical Specification | Ingestion, Knowledge Compilation, Ontology, Hybrid Retrieval, Permission-aware Index |
| 3 | Atlassian Integration — Technical Specification | JSM, Jira, Confluence, and Bitbucket connectors, events, and APIs |
| 4 | Agent Runtime & Orchestration — Technical Specification | Dynamic task planning, agent capabilities, scheduling, execution, recovery, and governance |
| 5 | Security & Permission Architecture | Permission inheritance, derived permissions, authorization, approval, and audit |
| 6 | Customer Intelligence — SRS | Customer 360, impact analysis, customer risk |
| 7 | Ticket & Incident Intelligence — SRS | Classification, similar tickets, incident correlation, and SLA risk |

The detailed technical specification of PRE should be completed first. It determines how the whole product organizes retrieval, agents, analysis, and Atlassian operations into a recoverable, auditable business loop.

---

# 24. Final Product Architecture Summary

The core of Customer Service Intelligence is no longer a collection of independent AI features. It is an intelligence system centered on the customer problem, grounded in evidence, and aimed at business resolution.

Overall relationship:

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

The resulting business loop:

**JSM Ticket → Problem Creation → Dynamic Investigation → Evidence Collection → Problem Correlation → Root Cause Hypotheses → Solution Planning → Approval & Execution → Resolution Validation → Knowledge Feedback**

Where:

- **Customer Service Intelligence** is the complete product.
- **Problem Resolution Engine** is the core business-coordination subsystem.
- **Hybrid Wiki-RAG** is the shared knowledge and evidence infrastructure.
- **Agent Capabilities** are the dynamic investigation and analysis capabilities.
- **Rovo** is one of the user-facing agent interaction entry points.
- **Atlassian Forge** is the application runtime and ecosystem integration platform.
- **Jira / JSM / Confluence / Bitbucket** are the sources of business data and the targets of business operations.

What the product must ultimately achieve is not "let AI answer questions for support staff." It is:

> Let the system keep investigating a customer problem, collect evidence, build associations, verify hypotheses, drive the fix, and turn verified results into organizational knowledge.
