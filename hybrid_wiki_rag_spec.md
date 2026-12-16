# Hybrid Wiki-RAG Architecture Specification and Build Guide

**Version**: v1.1
**Positioning**: A next-generation hybrid knowledge-base and agent architecture for complex reasoning, long-term knowledge accumulation, and high-trust provenance.

---

## 1. Core Definition

**Hybrid Wiki-RAG** is a knowledge-system architecture that deeply fuses an **LLM Wiki** (a structured knowledge network incrementally compiled at write time) with **Hybrid Retrieval** (a read-time engine that combines dense vectors, sparse keywords, and graph traversal).

* **Core idea**: Do not destructively chunk and passively retrieve raw documents that have not been cleaned. At write time, an LLM agent first distills, disambiguates, deduplicates, and compiles source material into a Markdown knowledge base of entries linked by `[[bidirectional links]]`. At read time, a hybrid retrieval engine locates the core entries, follows the link graph for bounded multi-hop expansion, and, when necessary, drills back into the original documents to verify details.

* **Pain points addressed**:
  * Overcome the failure modes of **traditional RAG**: chunk boundaries that break meaning, conflicting recall across old and new versions, broken multi-hop reasoning across documents, and fragmented context.
  * Break through the limits of a **pure file-system LLM Wiki**: once the corpus grows to thousands or tens of thousands of pages, full-catalog scans degrade navigation efficiency and hit the context-window ceiling.

---

## 2. Three-Layer Storage Architecture

Hybrid Wiki-RAG uses a three-layer decoupled design: **Raw Evidence — Compiled Knowledge — Hybrid Index**.

```text
+-------------------------------------------------------------------+
|                     Agent Control Plane                            |
|   [Query & Graph Traversal Loop]   [Ingest & Lint Compiler Loop]  |
+---------------------------------+---------------------------------+
                                  |
         +------------------------+------------------------+
         v                                                 v
+---------------------------------+       +-------------------------+
|  Layer 3: Hybrid Index          |       | Layer 2: Compiled Wiki  |
| - Dense vector index            |<----->| - Atomic Markdown pages |
|   (page / H2 section)           | sync  | - YAML frontmatter      |
| - BM25 full-text inverted index | build | - [[bidirectional]] net |
| - Link-graph adjacency          |       | - index.md & log.md     |
|   (SQLite / graph)              |       +------------+------------+
+---------------------------------+                    | provenance
                                                       v
                                          +-------------------------+
                                          | Layer 1: Raw Evidence   |
                                          | - Read-only originals:  |
                                          |   docs / filings / code |
                                          | - Immutable, precisely  |
                                          |   locatable             |
                                          +-------------------------+
```

### 2.1 Layer 1: Raw Evidence (`raw/`)

* **Nature**: Read-only and immutable. The factual baseline and single source of truth.
* **Content**: Unmodified PDFs, web clippings, code repositories, meeting notes, experiment logs, and data reports.
* **Responsibility**: Preserve the full original context and precise details. This layer is the endpoint for final fact-checking and citation provenance.

### 2.2 Layer 2: Compiled Knowledge (`wiki/`)

* **Nature**: A persistent Markdown knowledge graph, incrementally maintained by an LLM agent.
* **Content**:
  * **Atomic pages**: Markdown files organized by concept (`concepts/`), entity (`entities/`), and cross-document synthesis (`syntheses/`).
  * **Structured metadata (YAML frontmatter)**: `page_id`, `tags`, `status` (`active` / `disputed` / `deprecated`), `updated_at`, and `source_refs`.
  * **Bidirectional link network (`[[Target]]`)**: Explicitly expresses prerequisites, causality, comparison, and ownership.
  * **Global navigation and audit log**: `index.md` (a categorized catalog with one-line summaries) and `log.md` (an append-only history of incremental changes).

### 2.3 Layer 3: Hybrid Index and Graph

* **Nature**: A retrieval substrate that accelerates search over a large page corpus. It is derived entirely from `wiki/`.
* **Components**:
  * **Page- and section-level vector index**: Embeddings over a full-page summary or an H2 section, so semantic integrity is not broken.
  * **BM25 sparse index**: Literal recall for proper nouns, configuration keys, version codes, and exact terminology.
  * **Link graph**: A directed adjacency list built by parsing every `[[bidirectional link]]` in the corpus. Supports millisecond 1-hop / 2-hop neighborhood expansion, plus in-degree and orphan analysis.

---

## 3. Build and Implementation from Scratch

The core engineering principle: **compile knowledge first, then index the compiled wiki pages. Do not chunk and index raw, dirty source data directly.**

### Step 1: Scaffold the directory layout and compilation contract

1. **Create the physical directory structure**:

   ```text
   knowledge_base/
   ├── SCHEMA.md             # Compilation contract: granularity, naming, conflict handling, provenance
   ├── raw/                  # Read-only source archive (by date or topic)
   ├── wiki/                 # Compiled knowledge base
   │   ├── index.md          # Global catalog and one-line page summaries
   │   ├── log.md            # Append-only change audit log
   │   ├── concepts/         # Core concepts and mechanisms
   │   ├── entities/         # Projects, people, components, companies, and other entities
   │   └── syntheses/        # Cross-document syntheses and topical analyses
   └── .index/               # Derived indexes (vector store, BM25, SQLite link graph)
   ```

2. **Define the page format (frontmatter + body)**:

   ```markdown
   ---
   page_id: concepts/hybrid_wiki_rag
   tags: [architecture, rag, knowledge-graph]
   status: active
   updated_at: 2026-12-15
   source_refs:
     - raw/2026-12/llm_wiki_notes.md
   ---

   # Hybrid Wiki-RAG

   ## Core mechanism
   Combines write-time compilation from [[LLM Wiki]] with read-time routing from [[Hybrid Retrieval]]... [source: raw/2026-12/llm_wiki_notes.md#L12]

   ## Synthesis and analysis
   (Every conclusion inferred across sources must live in this section and cite its basis.)
   ```

3. **Write the `SCHEMA.md` compilation contract.** It must state that each page focuses on a single topic, when to create a new page versus merge into an existing one, that a newer fact superseding an older conclusion must keep an account of the change, and that dangling links to files that do not exist are forbidden.

### Step 2: Build the write-time compilation pipeline (Ingest Compiler)

1. **Parse and ingest documents.** Placing new material in `raw/` triggers the Ingest Agent.

2. **Incremental diff and knowledge fusion**:
   * The agent reads the full new source, together with retrieved existing pages and `index.md`, and extracts new entities, new conclusions, and version changes.
   * It **incrementally revises** existing pages (add evidence, correct stale conclusions, mark conflicts explicitly), creates new pages for independent new topics, and adds `[[bidirectional links]]`.

3. **Sync navigation and audit.** After each page write, update the summary entry in `index.md` and append an immutable change record to `log.md` (time, operation type, affected pages, and `raw/` source).

### Step 3: Build the derived hybrid index over wiki pages

Build the three indexes only over compiled pages under `wiki/`. Incremental rebuilds may be triggered by file hashes.

1. **Dense vector index (Semantic Index)**:
   * **Chunk granularity**: Prefer embedding a **whole page** (with title and tags) or an **H2 section**. Do not hard-cut on a fixed token window.
   * **Storage**: `SQLite-vec`, `LanceDB`, or `Chroma` for local lightweight use; `Qdrant`, `Milvus`, or `pgvector` when serving a team.

2. **Sparse keyword index (Lexical / BM25)**:
   * Build a BM25 inverted index over titles, tags, and body (for example `SQLite FTS5`, `tantivy`, or `rank_bm25`) so proper nouns, abbreviations, and code symbols match exactly.

3. **Link-graph index**:
   * Parse `[[target page]]` in each page with a regular expression, normalize the target, and write a relation table such as SQLite `wiki_links(source_id, target_id, context_snippet)`.
   * Support fast lookup of `out_links`, `in_links`, 1-hop / 2-hop neighborhoods, and zero-in-degree orphans.

### Step 4: Assemble the online retrieval and multi-hop routing engine

Expose four read-only tools to the query agent and orchestrate them with a fixed state machine:

1. **`hybrid_search(query, filters, top_k)`**: Run vector search and BM25 in parallel, fuse rankings with RRF (reciprocal rank fusion), and return only `page_id`, `title`, `summary`, and `source_refs` for matched pages. This keeps the first-round context small.

2. **`read_wiki_page(page_id, sections)`**: Read the full text of a highly relevant page, or a named H2 section, on demand.

3. **`expand_link_graph(center_page_id, direction, hops)`**: Expand 1–2 hops along `wiki_links` and return neighboring page summaries, filling in prerequisite definitions, related components, or opposing views.

4. **`inspect_raw_source(source_path, locator)`**: When the question needs an exact number, the original wording of a clause, a boundary parameter, or a check against conflicting conclusions, read the file in `raw/` and verify the source text.

### Step 5: Add periodic lint and the write-back loop

1. **Automated static lint.** Periodically scan `wiki/` for broken links (target page missing), ambiguous links (same-name collisions), orphan pages (in-degree 0), and `raw/` citation paths that no longer resolve.

2. **Semantic quality-audit agent.** Periodically sample recently changed pages and their 1-hop neighborhood. Detect stale conclusions, cross-page factual conflicts, and highly overlapping fragment pages. Emit `lint_report.md` to drive repairs.

3. **Controlled write-back from query results.** During a complex Q&A, if the agent produces a high-value cross-document synthesis or finds an error in an old page, a verified, controlled write-back may persist it under `wiki/syntheses/`.

---

## 4. Core Runtime State Machine

### 4.1 Read-time routing and multi-hop query state machine (Query & Traversal Loop)

```text
[Receive Query]
     │
     ▼
[1. Hybrid Recall] ──► Vector + BM25 + metadata filters; recall Top-K page summaries
     │
     ▼
[2. Selective Read] ──► Read highly relevant page bodies; build an evidence ledger
     │
     ▼
[3. Sufficiency Check] ── Is the information closed? (bounded by max steps / hop budget)
     ├── Missing prerequisites or related concepts ──► [4a. Graph Expand (1~2 hops)] ──► return to step 2
     ├── Missing hard numbers, or a conflict exists ─► [4b. Raw Source Verify] ────────► return to step 3
     └── Evidence is sufficient, or the budget is hit ► [5. Synthesize Answer] ──► answer with provenance
                                   │
                                   ▼ (optional: a high-value new synthesis)
                             [6. Controlled Write-back] ──► write the page & log.md
```

---

## 5. Engineering Constraints and Anti-Hallucination Controls

1. **Strict separation of fact and inference.** Pages and answers must distinguish “established facts sourced from `raw/`” from “syntheses inferred across sources.” Speculation must not be phrased as if it were the original text.

2. **Raw-first precision for numbers and details.** Any concrete quantitative figure, timestamp, or hard rule may be stated as established fact only after it has been checked against the `raw/` source.

3. **Bounded exploration.** Cap the query state machine with a maximum reasoning-step count (for example `MAX_STEPS = 8`), a maximum hop count (default $\le 2$), and a maximum number of full-page reads. This prevents context explosion and infinite loops.

4. **Deterministic post-checks.** Before every page write or edit, automatically validate every `[[link]]` and every `source_refs` entry. Dead links and fabricated citations must not enter the knowledge base.

---

## 6. Comparison with Traditional RAG and a Pure LLM Wiki

| Dimension | Traditional RAG | Pure LLM Wiki | Hybrid Wiki-RAG |
| :--- | :--- | :--- | :--- |
| **When knowledge is processed** | Fragments are assembled ad hoc at read time | A structured network is incrementally compiled at write time | **Write-time compilation and distillation, plus read-time hybrid routing** |
| **Shape of context** | Fixed-length chunks | Interlinked Markdown pages | **Atomic pages + neighborhood subgraph + source excerpts** |
| **Multi-hop cross-document reasoning** | Weak (related context is easily lost) | Strong (natural navigation along links) | **Strong (hybrid first hop + bounded graph expansion)** |
| **Data scale** | Hundreds of thousands to tens of millions of raw documents | Tens to hundreds of core sources | **Thousands to tens of thousands of deep knowledge pages, backed by a large raw corpus** |
| **Factual precision** | Depends on whether the right chunk is recalled | Depends on how faithfully the compiled summary preserves the source | **Wiki narrative synthesis + precise drill-through verification against raw** |
