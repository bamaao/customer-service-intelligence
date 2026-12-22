# Customer Service Intelligence

![Customer Service Intelligence](thumbnail.png)

Customer Service Intelligence（CSI）是面向 Jira Service Management 的 Atlassian Forge 应用。它从客户工单出发，汇集 Jira 与 Confluence 中的证据，把资料编译成 Hybrid Wiki-RAG 知识库，再通过问题解决引擎（PRE）推进调查，直到由人确认原因和方案。

产品目标是帮助支持人员理解问题、定位原因并推动解决。工单分类、知识检索和对话服务于这条闭环。

English version: [README.md](README.md).

## 能做什么

一次完整使用通常是：

1. 在知识智能中导入源文档，并编译成 Wiki 词条。
2. 为受影响客户创建 Jira Service Management 工单。
3. 在管理页勾选要拉取的 Jira 项目，服务工作台才会列出这些工单。
4. 在工单智能中打开工单，并启动 PRE 调查。
5. 记录证据、提出假设、提出方案、验证结果，并确认根因。
6. 把已确认的处理过程留成知识草稿，供后续审核和编译。

事实、推断和假设分开保存。诊断、检索命中和人工审核可以追加任务或证据，不会把假设写成已确认。根因要在验证之后由人确认。

## 仓库结构

```text
autowiki/
├── customer-service-intelligence/   Forge 应用：UI Kit 页面、resolver、SQL、对象存储
├── csi-service/                     Forge 服务使用的 Rust/Axum 容器
├── data/                            样例资料和演示案卷
├── docs/plans/                      实施计划
├── recordings/                      演示视频和缩略图
├── screens/                         产品设计稿
├── Customer_Service_Intelligence_v2.0.md
├── Customer_Service_Intelligence_v2.0.zh_CN.md
├── hybrid_wiki_rag_spec.md
├── hybrid_wiki_rag_spec.zh_CN.md
├── thumbnail.png
├── README.md
└── README.zh_CN.md
```

`screens/` 里是设计稿。线上页面读取 Jira、Forge SQL 和已编译 Wiki。

## 架构

```text
Jira / JSM 工单          Confluence 页面          上传文本
        \                      |                      /
         \                     |                     /
          v                    v                    v
                 写时知识编译
          原始证据  →  Wiki 词条  →  混合索引
                               |
                               v
                    工单智能 / PRE
                               |
                               v
              证据 → 假设 → 方案 → 验证
                               |
                               v
                    人工确认 → 知识草稿
```

| 层次 | 位置 | 作用 |
| --- | --- | --- |
| 界面 | `customer-service-intelligence/src/frontend` 的 Forge UI Kit | 侧栏页面和 JSM 工单面板 |
| 调查状态 | Forge SQL | 问题、证据、假设、方案、任务、审计 |
| 原文和 Wiki 文件 | Forge Object Store | `knowledge-base/raw`、Wiki Markdown、schema、巡检报告 |
| 关键词和链接索引 | Forge SQL（`wiki_postings`、`wiki_documents`、`wiki_links`） | BM25 检索和链接图扩展 |
| 稠密向量 | Cloudflare Vectorize 索引 `csi-wiki` | 基于 bge-m3 向量的近邻检索 |
| 模型 | Cloudflare Workers AI | Llama 3.3 70B 负责编译 / 查询 / 巡检；`@cf/baai/bge-m3` 负责向量 |
| 容器 | `csi-service` | 健康检查和调查 HTTP 接口；现场工单页通过 Node resolver 读 Jira |

没有配置 Cloudflare 凭证时，编译和查询走规则，检索没有稠密向量。如果设置了 `GEMINI_API_KEY` 且没有 Cloudflare 凭证，向量可以改走 Gemini。

## 应用页面

Jira 全局页侧栏目前打开这些页面：

| 页面 | 作用 |
| --- | --- |
| 服务工作台 | 列出已保存项目中的未关闭工单，并给出队列计数 |
| 客户 360 | 按客户组织汇总工单和调查状态 |
| 工单智能 | 展示工单原文、抽出的观察、相似工单和 Confluence 命中 |
| 问题解决 | PRE 调查：缺口、证据、假设、方案、验证、确认 |
| 知识智能 | 收录来源、已编译 Wiki 目录、检索和巡检 |
| 管理 | 安装状态、模型连接、项目选择、保留策略、检索上限 |

应用还注册了 Jira 工单面板、JSM 与客户服务队列页、Confluence 全局页，以及只读 Rovo 助手 `CSI Reader`。该助手可以读工单、读问题、检索 Wiki。

请先在管理页保存要拉取的 Jira 项目。保存之前，工作台队列保持为空。

## Hybrid Wiki-RAG

写时编译把源资料变成带引用的 Wiki 词条。读时检索同时使用：

- BM25 关键词检索
- 稠密向量近邻
- 链接图扩展

知识智能可以搜索 Confluence、抓取选定页面、上传文本文件，或保存带标题的文本来源。编译会写出 Wiki 目录和索引。检索返回带引用的命中。巡检报告过期、冲突或重叠的页面。

架构说明见 [hybrid_wiki_rag_spec.zh_CN.md](hybrid_wiki_rag_spec.zh_CN.md)。

## 问题解决引擎

PRE 为每个问题保存一次调查。打开工单调查时，会记下工单原文里的观察。版本、环境等原文没有的字段会变成待人补充的缺口，并标明是人工填写，不是工单原文。

随后可以由人：

- 推进一轮调查
- 记录证据
- 提出带支持证据的假设
- 提出带验证标准的方案
- 标记验证通过或失败
- 确认根因

确认根因必须由人完成。闭环可以生成类似 `KNW-0001` 的待编译知识草稿。发布知识是单独的审核步骤。

对 Jira 和 Confluence 的受控写入要经过申请和批准。Rovo 助手保持只读。

产品说明见 [Customer_Service_Intelligence_v2.0.zh_CN.md](Customer_Service_Intelligence_v2.0.zh_CN.md)。

## 环境要求

- Node.js 24，与 Forge 运行时 `nodejs24.x` 一致
- 已登录应用所属 Atlassian 开发者账号的 Forge CLI
- Jira 站点；Confluence 可选，但搜索和抓取页面需要它
- 如需构建或测试 `csi-service`，准备 Rust 工具链
- 如需模型编译和稠密检索，准备带 Workers AI 和 Vectorize 的 Cloudflare 账号

Bitbucket 工作区权限不能和 Jira 站点权限写在同一个 Forge 应用里。没有这些权限时，变更和部署检索保持为空。

## 本地准备

安装 Forge 应用依赖并运行 Node 测试：

```bash
cd customer-service-intelligence
npm install
npm test
```

运行 Rust 服务测试：

```bash
cd csi-service
cargo test
```

本地启动容器：

```bash
cd csi-service
cargo run
```

服务依次读取 `SERVER_PORT`、`PORT`，都没有时使用 `8080`。`GET /health` 返回 `{"status":"ok"}`。

## Forge 配置

在 `customer-service-intelligence/` 中：

```bash
forge variables set CLOUDFLARE_ACCOUNT_ID <account-id>
forge variables set --encrypt CLOUDFLARE_API_TOKEN <api-token>
```

可选：

```bash
forge variables set --encrypt GEMINI_API_KEY <api-key>
```

Cloudflare 令牌需要 Workers AI 权限。稠密检索还需要 Vectorize 对 `csi-wiki` 索引的写入权限（1024 维，余弦）。

部署并安装：

```bash
forge deploy
forge install
```

把应用安装到 Jira。如果知识智能需要搜索和抓取页面，也安装到 Confluence。

安装之后：

1. 打开管理页，保存要展示工单的 Jira 项目。
2. 打开知识智能，加入来源并编译。
3. 打开服务工作台，确认工单已经列出。
4. 从工单智能启动 PRE。

## 演示材料

| 路径 | 内容 |
| --- | --- |
| [data/cases/cloudflare-http-500](data/cases/cloudflare-http-500/README.md) | 基于公开支持文档和事故复盘的 Cloudflare HTTP 500 案卷 |
| [data/cases/order-api-504](data/cases/order-api-504/README.md) | 订单 API 升级到 3.2.1 后的 504 案卷 |
| [data/cases/settlement-api-503](data/cases/settlement-api-503/README.md) | 结算 API 升级到 4.1.1 后的 503 案卷 |
| [recordings/csi-cloudflare-demo-en.mp4](recordings/csi-cloudflare-demo-en.mp4) | Cloudflare 案卷的英文演示 |
| [thumbnail.png](thumbnail.png) | 项目缩略图 |

Cloudflare 案卷使用 Cloudflare 公开文档。该案卷中的客户工单按演示需要，重建了客户可见症状。

## 规格文档

- [Customer_Service_Intelligence_v2.0.zh_CN.md](Customer_Service_Intelligence_v2.0.zh_CN.md) — 产品与系统规格
- [hybrid_wiki_rag_spec.zh_CN.md](hybrid_wiki_rag_spec.zh_CN.md) — Hybrid Wiki-RAG 规格
- [docs/plans](docs/plans) — 实施计划

## 许可证

本仓库目前没有声明许可证。
