# Customer Service Intelligence

![Customer Service Intelligence](thumbnail.png)

Customer Service Intelligence (CSI) is an Atlassian Forge app for Jira Service Management. It takes a customer ticket, gathers evidence from Jira and Confluence, compiles that material into a Hybrid Wiki-RAG knowledge base, and runs a Problem Resolution Engine (PRE) investigation until a person confirms the cause and the solution.

The product goal is to help support staff understand the problem, locate the cause, and drive the resolution. Ticket classification, wiki search, and chat are supporting pieces of that loop.

中文说明见 [README.zh_CN.md](README.zh_CN.md).

## What it does

A typical run looks like this:

1. Import source documents into Knowledge Intelligence and compile them into wiki pages.
2. Open Jira Service Management tickets for the affected customers.
3. Select the Jira projects on Admin so Service Workspace can pull those tickets.
4. Open a ticket in Ticket Intelligence and start a PRE investigation.
5. Record evidence, propose a hypothesis, propose a solution, validate the result, and confirm the root cause.
6. Keep the confirmed resolution as a knowledge draft for later review and compilation.

Facts, inferences, and hypotheses stay separate. Diagnostics, retrieval hits, and human review can add tasks or evidence. They do not mark a hypothesis as confirmed. A person confirms the root cause after validation.

## Repository layout

```text
autowiki/
├── customer-service-intelligence/   Forge app: UI Kit pages, resolvers, SQL, object store
├── csi-service/                     Rust/Axum container used by the Forge service
├── data/                            Sample source notes and demo case files
├── docs/plans/                      Implementation plans
├── recordings/                      Demo video and thumbnail
├── screens/                         Product design mockups
├── Customer_Service_Intelligence_v2.0.md
├── Customer_Service_Intelligence_v2.0.zh_CN.md
├── hybrid_wiki_rag_spec.md
├── hybrid_wiki_rag_spec.zh_CN.md
├── thumbnail.png
├── README.md
└── README.zh_CN.md
```

`screens/` holds design mockups. Live pages read Jira, Forge SQL, and the compiled wiki.

## Architecture

```text
Jira / JSM tickets          Confluence pages          Uploaded text
        \                         |                        /
         \                        |                       /
          v                       v                      v
                 Knowledge compile (write time)
          raw evidence  →  wiki pages  →  hybrid index
                               |
                               v
                    Ticket Intelligence / PRE
                               |
                               v
              evidence → hypothesis → solution → validation
                               |
                               v
                    human confirmation → knowledge draft
```

| Layer | Where it lives | Role |
| --- | --- | --- |
| UI | Forge UI Kit in `customer-service-intelligence/src/frontend` | Sidebar pages and the JSM issue panel |
| Investigation state | Forge SQL | Problems, evidence, hypotheses, solutions, tasks, audit |
| Raw sources and wiki files | Forge Object Store | `knowledge-base/raw`, wiki Markdown, schema, lint report |
| Keyword and link index | Forge SQL (`wiki_postings`, `wiki_documents`, `wiki_links`) | BM25 lookup and link-graph expansion |
| Dense vectors | Cloudflare Vectorize index `csi-wiki` | Nearest-neighbor search over bge-m3 embeddings |
| Models | Cloudflare Workers AI | Llama 3.3 70B for compile / query / lint; `@cf/baai/bge-m3` for embeddings |
| Container | `csi-service` | Health check and investigation HTTP API; live ticket pages read Jira through the Node resolver |

If Cloudflare credentials are missing, compile and query stay on rules, and search has no dense vectors. Gemini embeddings can be used as a fallback when `GEMINI_API_KEY` is set and Cloudflare credentials are not.

## App pages

The Jira global page sidebar currently opens:

| Page | Purpose |
| --- | --- |
| Service Workspace | Open tickets from the saved Jira projects, with queue counts |
| Customer 360 | Tickets and investigation status grouped by customer organization |
| Ticket Intelligence | Ticket text, extracted observations, similar tickets, and Confluence hits |
| Problem Resolution | PRE investigation: gaps, evidence, hypotheses, solutions, validation, confirmation |
| Knowledge Intelligence | Source ingest, compiled wiki directory, search, and lint |
| Admin | Installation status, model connectors, project selection, retention, search budget |

The app also registers a Jira issue panel, JSM and customer-service queue pages, a Confluence global page, and a read-only Rovo agent (`CSI Reader`) that can read a ticket, read a problem, and search the wiki.

On Admin, save the Jira projects to pull. The workspace queue stays empty until those projects are saved.

## Hybrid Wiki-RAG

Write-time compile turns source material into wiki pages with citations. Read-time search combines:

- BM25 keyword lookup
- dense vector nearest neighbors
- link-graph expansion

Knowledge Intelligence can search Confluence, fetch a chosen page, upload text files, or save a titled text source. Compile writes the wiki directory and indexes. Search returns cited hits. Lint reports stale, conflicting, or overlapping pages.

See [hybrid_wiki_rag_spec.md](hybrid_wiki_rag_spec.md) for the architecture specification.

## Problem Resolution Engine

PRE stores one investigation per problem. Opening a ticket investigation records observations from the ticket text. Missing fields such as version or environment become gaps for a person to fill; those values are marked as supplied, not as ticket text.

A person can then:

- advance an investigation round
- record evidence
- propose a hypothesis with supporting evidence
- propose a solution with validation criteria
- mark validation passed or failed
- confirm the root cause

Confirming the cause requires a person. Closing the loop can produce a knowledge draft such as `KNW-0001` in pending compilation. Publishing knowledge is a separate review step.

Controlled Jira and Confluence writes go through request and approval. The Rovo agent stays read-only.

See [Customer_Service_Intelligence_v2.0.md](Customer_Service_Intelligence_v2.0.md) for the product specification.

## Requirements

- Node.js 24, matching the Forge runtime `nodejs24.x`
- Forge CLI, logged in to the Atlassian developer account that owns the app
- A Jira site; Confluence is optional but needed for page search and fetch
- Rust toolchain, if you build or test `csi-service`
- Optional Cloudflare account with Workers AI and Vectorize, for model compile and dense search

Bitbucket workspace scopes cannot be declared in the same Forge app as Jira site scopes. Change and deployment search stays empty without those scopes.

## Local setup

Install Forge app dependencies and run the Node tests:

```bash
cd customer-service-intelligence
npm install
npm test
```

Run the Rust service tests:

```bash
cd csi-service
cargo test
```

Start the container locally:

```bash
cd csi-service
cargo run
```

The service listens on `SERVER_PORT`, then `PORT`, then `8080`. `GET /health` returns `{"status":"ok"}`.

## Forge configuration

From `customer-service-intelligence/`:

```bash
forge variables set CLOUDFLARE_ACCOUNT_ID <account-id>
forge variables set --encrypt CLOUDFLARE_API_TOKEN <api-token>
```

Optional:

```bash
forge variables set --encrypt GEMINI_API_KEY <api-key>
```

The Cloudflare token needs Workers AI access. Dense search also needs Vectorize write access for the `csi-wiki` index (1024 dimensions, cosine).

Deploy and install:

```bash
forge deploy
forge install
```

Install the app on Jira. Install it on Confluence as well if Knowledge Intelligence should search and fetch pages.

After install:

1. Open Admin and save the Jira projects whose tickets should appear.
2. Open Knowledge Intelligence, add sources, and compile.
3. Open Service Workspace and confirm the tickets are listed.
4. Start PRE from Ticket Intelligence.

## Demo material

| Path | Content |
| --- | --- |
| [data/cases/cloudflare-http-500](data/cases/cloudflare-http-500/README.md) | Cloudflare HTTP 500 case built from public support docs and incident write-ups |
| [data/cases/order-api-504](data/cases/order-api-504/README.md) | Order API 504 after release 3.2.1 |
| [data/cases/settlement-api-503](data/cases/settlement-api-503/README.md) | Settlement API 503 after release 4.1.1 |
| [recordings/csi-cloudflare-demo-en.mp4](recordings/csi-cloudflare-demo-en.mp4) | English walkthrough of the Cloudflare case |
| [thumbnail.png](thumbnail.png) | Project thumbnail |

The Cloudflare case uses public Cloudflare documentation. Customer tickets in that case reconstruct customer-visible symptoms for the demo.

## Specifications

- [Customer_Service_Intelligence_v2.0.md](Customer_Service_Intelligence_v2.0.md) — product and system specification
- [hybrid_wiki_rag_spec.md](hybrid_wiki_rag_spec.md) — Hybrid Wiki-RAG specification
- [docs/plans](docs/plans) — implementation plans

## License

This repository does not currently declare a license.
