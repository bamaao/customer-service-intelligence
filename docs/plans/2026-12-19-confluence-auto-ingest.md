# Confluence 变更后自动重新抓取并 Ingest Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 已经加入知识库的 Confluence 页在更新、进回收站、删除或恢复时，自动重新抓取或拿掉原文，并自动 Ingest。

**Architecture:** 新增 Confluence 页面事件处理 `handleConfluencePageEvent`。它只处理库里已有的 `confluence-{pageId}`，以及恢复名单 `csi-wiki-confluence-restore` 里的页面。正文变化后写入已保存资料、标成 `processing`，再推进现有 `wiki-ingest` 队列。回收站和删除复用现在的删除重写路径，成功后才写入恢复名单。`ingestQueuedKnowledge` 读取队列里的 trigger；Ingest 结束后若库里正文仍和最新快照不一致，再排一次。第一次抓取仍停在等待清单，等人点「加入这一篇」。已在库里的页面，手动再抓到变化后也自动 Ingest。

**Tech Stack:** Forge trigger、现有 `@forge/events` 队列 `wiki-ingest`、`readModel.js`、`node --test`。

设计依据：`docs/plans/2026-12-19-confluence-auto-ingest-design.md`。

不提交，除非用户要求。工作区里已有未提交的收录和 Ingest 改动，这次继续在当前目录做，不另开 worktree。

---

### Task 1: 清单接上 Confluence 页面事件

**Files:**
- Modify: `customer-service-intelligence/manifest.yml`
- Modify: `customer-service-intelligence/src/index.js`
- Modify: `customer-service-intelligence/src/readModel.js`
- Test: `customer-service-intelligence/src/readModel.test.js`

**Step 1: Write the failing test**

在 `readModel.test.js` 现有 manifest 测试里补这些断言：

```javascript
assert.match(manifest, /avi:confluence:updated:page/);
assert.match(manifest, /avi:confluence:trashed:page/);
assert.match(manifest, /avi:confluence:deleted:page/);
assert.match(manifest, /avi:confluence:restored:page/);
assert.match(manifest, /read:confluence-content\.summary/);
assert.match(manifest, /index.onConfluencePageEvent/);
```

再加一条：

```javascript
test('a confluence event for a page that is not in the library is ignored', async () => {
  const objectStore = createMemoryObjectStore();
  let pageCalls = 0;
  const result = await handleConfluencePageEvent({
    event: {
      eventType: 'avi:confluence:updated:page',
      content: { id: '5603329' },
    },
    context: { installation: installed },
    objectStore,
    jira: {
      confluencePage: async () => {
        pageCalls += 1;
        return { id: '5603329', title: '手册', text: '新正文', url: '/wiki/5603329' };
      },
    },
  });
  assert.equal(result.ignored, true);
  assert.equal(pageCalls, 0);
  assert.equal(await objectStore.get('csi-wiki-corpus'), null);
});
```

测试文件顶部增加：

```javascript
import { SERVICE_KEY, createReadHandlers, handleConfluencePageEvent, ingestQueuedKnowledge, runScheduledLint } from './readModel.js';
```

**Step 2: Run test to verify it fails**

Run: `npm test`

Working directory: `g:\apps\autowiki\customer-service-intelligence`

Expected: FAIL，manifest 对不上新事件，或 `handleConfluencePageEvent` 还没有导出。

**Step 3: Write minimal implementation**

`manifest.yml` 的 `permissions.scopes` 增加：

```yaml
    - read:confluence-content.summary
```

`modules.trigger` 增加：

```yaml
    - key: confluence-page-changed
      function: confluencePageEvent
      events:
        - avi:confluence:updated:page
        - avi:confluence:trashed:page
        - avi:confluence:deleted:page
        - avi:confluence:restored:page
```

`modules.function` 增加：

```yaml
    - key: confluencePageEvent
      handler: index.onConfluencePageEvent
```

`readModel.js` 先导出最小函数：

```javascript
export async function handleConfluencePageEvent({ event, context, objectStore, jira } = {}) {
  const pageId = String(event?.content?.id || '').trim();
  const documentId = pageId ? `confluence-${pageId}` : '';
  const corpus = await loadCorpus(objectStore);
  const uploads = await loadUploads(objectStore);
  const known =
    Boolean(documentId) &&
    ((corpus?.raw || []).some((document) => document.id === documentId) ||
      uploads.some((document) => document.id === documentId));
  if (!known) {
    return { ignored: true };
  }
  return { ignored: false, documentId };
}
```

`index.js` 增加：

```javascript
import { createReadHandlers, handleConfluencePageEvent, ingestQueuedKnowledge, runScheduledLint } from './readModel.js';

export const onConfluencePageEvent = (event, context) =>
  handleConfluencePageEvent({
    event,
    context: backgroundContext(event, context),
    objectStore,
    jira,
    problemStore,
    enqueueIngest: enqueueWikiIngest,
  });
```

**Step 4: Run test to verify it passes**

Run: `npm test`

Expected: PASS

---

### Task 2: 正文没变时不 Ingest

**Files:**
- Modify: `customer-service-intelligence/src/readModel.js`
- Test: `customer-service-intelligence/src/readModel.test.js`

**Step 1: Write the failing test**

```javascript
test('an updated confluence page with the same title and text is not ingested again', async () => {
  const problemStore = createMemoryProblemStore();
  await problemStore.save({
    id: 'PRB-7',
    summary: '升级到 3.2.1 后出现超时',
    status: 'Investigation',
    tickets: [],
    steps: [],
    hypotheses: [],
    evidence: [],
    knowledge: [],
    plans: [],
    actions: [],
    audit: [],
    tasks: [],
    recommendedActions: [],
  });
  const objectStore = createMemoryObjectStore();
  let queued = 0;
  const handlers = createReadHandlers({
    problemStore,
    objectStore,
    now: () => '2026-12-19T08:00:00.000Z',
    enqueueIngest: async () => {
      queued += 1;
    },
    jira: {
      confluencePage: async () => ({
        id: '5603329',
        title: 'API Gateway 504 排查手册',
        text: '订单 API 返回 HTTP 504。',
        url: '/wiki/5603329',
      }),
    },
  });
  const context = { installation: installed };
  await handlers.fetchConfluencePage({ context, payload: { id: '5603329' } });
  await handlers.addSavedKnowledge({ context, payload: { id: 'confluence-5603329' } });
  await ingestQueuedKnowledge({ context, problemStore, objectStore });
  const before = JSON.parse(await objectStore.get('csi-wiki-corpus'));

  const result = await handleConfluencePageEvent({
    event: { eventType: 'avi:confluence:updated:page', content: { id: '5603329' } },
    context,
    objectStore,
    problemStore,
    jira: {
      confluencePage: async () => ({
        id: '5603329',
        title: 'API Gateway 504 排查手册',
        text: '订单 API 返回 HTTP 504。',
        url: '/wiki/5603329',
      }),
    },
    enqueueIngest: async () => {
      queued += 1;
    },
  });
  const after = JSON.parse(await objectStore.get('csi-wiki-corpus'));

  assert.equal(result.unchanged, true);
  assert.equal(queued, 1);
  assert.equal(after.compiledAt, before.compiledAt);
  assert.equal(after.raw.find((item) => item.id === 'confluence-5603329').text, '订单 API 返回 HTTP 504。');
});
```

第一次 `addSavedKnowledge` 会让 `queued` 变成 1，所以这里断言仍是 1。

**Step 2: Run test to verify it fails**

Run: `npm test`

Expected: FAIL，`result.unchanged` 不是 `true`。

**Step 3: Write minimal implementation**

在 `handleConfluencePageEvent` 里，页面已在库中且事件是 `avi:confluence:updated:page` 时，调用现有 `jira.confluencePage(pageId)`。用 `normalizeConfluenceDocument` 生成快照。若语料里已有同 id，且 `savedDocumentChanged(upload, existing)` 为 false，返回 `{ ignored: false, unchanged: true }`，不改存储、不排队。

读页失败或正文抽空时，这一步先保持旧快照，返回 `{ ignored: false, kept: true }`。完整失败用例放在 Task 4。

**Step 4: Run test to verify it passes**

Run: `npm test`

Expected: PASS

---

### Task 3: 正文变了就排队并重写 raw

**Files:**
- Modify: `customer-service-intelligence/src/readModel.js`
- Modify: `customer-service-intelligence/src/index.js`
- Modify: `customer-service-intelligence/locales/zh-CN.json`
- Modify: `customer-service-intelligence/locales/en-US.json`
- Test: `customer-service-intelligence/src/readModel.test.js`

**Step 1: Write the failing test**

```javascript
test('an updated confluence page with new text is ingested automatically', async () => {
  const problemStore = createMemoryProblemStore();
  await problemStore.save({
    id: 'PRB-7',
    summary: '升级到 3.2.1 后出现超时',
    status: 'Investigation',
    tickets: [],
    steps: [],
    hypotheses: [],
    evidence: [],
    knowledge: [],
    plans: [],
    actions: [],
    audit: [],
    tasks: [],
    recommendedActions: [],
  });
  const objectStore = createMemoryObjectStore();
  const handlers = createReadHandlers({
    problemStore,
    objectStore,
    now: () => '2026-12-19T08:00:00.000Z',
    enqueueIngest: async () => {},
    jira: {
      confluencePage: async () => ({
        id: '5603329',
        title: 'API Gateway 504 排查手册',
        text: '订单 API 返回 HTTP 504。',
        url: '/wiki/5603329',
      }),
    },
  });
  const context = { installation: installed };
  await handlers.fetchConfluencePage({ context, payload: { id: '5603329' } });
  await handlers.addSavedKnowledge({ context, payload: { id: 'confluence-5603329' } });
  await ingestQueuedKnowledge({ context, problemStore, objectStore });

  let queued = 0;
  const result = await handleConfluencePageEvent({
    event: { eventType: 'avi:confluence:updated:page', content: { id: '5603329' } },
    context,
    objectStore,
    problemStore,
    now: () => '2026-12-19T08:05:00.000Z',
    jira: {
      confluencePage: async () => ({
        id: '5603329',
        title: 'API Gateway 504 排查手册',
        text: '订单 API 返回 HTTP 504。先核对 Gateway 超时。',
        url: '/wiki/5603329',
      }),
    },
    enqueueIngest: async (trigger) => {
      queued += 1;
      assert.equal(trigger, 'confluence');
    },
  });
  const waiting = JSON.parse(await objectStore.get('csi-wiki-uploads')).documents.find(
    (item) => item.id === 'confluence-5603329',
  );
  assert.equal(result.queued, true);
  assert.equal(queued, 1);
  assert.equal(waiting.status, 'processing');
  assert.match(waiting.text, /先核对 Gateway 超时/);

  await ingestQueuedKnowledge({
    context,
    problemStore,
    objectStore,
    trigger: 'confluence',
    now: () => '2026-12-19T08:05:00.000Z',
  });
  const stored = JSON.parse(await objectStore.get('csi-wiki-corpus'));
  assert.equal(stored.trigger, 'confluence');
  assert.match(stored.raw.find((item) => item.id === 'confluence-5603329').text, /先核对 Gateway 超时/);
  assert.match(await objectStore.get('knowledge-base/raw/confluence-5603329.md'), /先核对 Gateway 超时/);
});
```

**Step 2: Run test to verify it fails**

Run: `npm test`

Expected: FAIL，事件处理后没有把新正文标成 `processing`，或 corpus trigger 仍是 `upload`。

**Step 3: Write minimal implementation**

正文有变化时：

1. `saveKnownDocument` 覆盖快照。
2. `markUploadStatus(..., 'processing')`。
3. 调用 `enqueueIngest('confluence')`。
4. 队列失败则 `markUploadStatus(..., 'failed')`，不改 corpus。

`enqueueWikiIngest` 改成：

```javascript
async function enqueueWikiIngest(trigger = 'upload') {
  const { Queue } = await import('@forge/events');
  await new Queue({ key: 'wiki-ingest' }).push({ body: { trigger } });
}
```

`onWikiIngest` 把 `event.body.trigger` 或 `event.trigger` 传给 `ingestQueuedKnowledge`。

`ingestQueuedKnowledge` 增加 `trigger = 'upload'`，并传给 `runCompile(..., { live: false, trigger })`。

语言包 `knowledge.trigger` 增加：

```json
"confluence": "Confluence 更新"
```

英文：

```json
"confluence": "Confluence update"
```

**Step 4: Run test to verify it passes**

Run: `npm test`

Expected: PASS

---

### Task 4: 读失败时保留旧快照

**Files:**
- Modify: `customer-service-intelligence/src/readModel.js`
- Test: `customer-service-intelligence/src/readModel.test.js`

**Step 1: Write the failing test**

```javascript
test('a confluence update that cannot be read keeps the previous snapshot', async () => {
  const problemStore = createMemoryProblemStore();
  await problemStore.save({
    id: 'PRB-7',
    summary: '升级到 3.2.1 后出现超时',
    status: 'Investigation',
    tickets: [],
    steps: [],
    hypotheses: [],
    evidence: [],
    knowledge: [],
    plans: [],
    actions: [],
    audit: [],
    tasks: [],
    recommendedActions: [],
  });
  const objectStore = createMemoryObjectStore();
  const handlers = createReadHandlers({
    problemStore,
    objectStore,
    now: () => '2026-12-19T08:00:00.000Z',
    enqueueIngest: async () => {},
    jira: {
      confluencePage: async () => ({
        id: '5603329',
        title: 'API Gateway 504 排查手册',
        text: '订单 API 返回 HTTP 504。',
        url: '/wiki/5603329',
      }),
    },
  });
  const context = { installation: installed };
  await handlers.fetchConfluencePage({ context, payload: { id: '5603329' } });
  await handlers.addSavedKnowledge({ context, payload: { id: 'confluence-5603329' } });
  await ingestQueuedKnowledge({ context, problemStore, objectStore });

  let queued = 0;
  const failed = await handleConfluencePageEvent({
    event: { eventType: 'avi:confluence:updated:page', content: { id: '5603329' } },
    context,
    objectStore,
    problemStore,
    jira: {
      confluencePage: async () => {
        throw new Error('unavailable');
      },
    },
    enqueueIngest: async () => {
      queued += 1;
    },
  });
  const empty = await handleConfluencePageEvent({
    event: { eventType: 'avi:confluence:updated:page', content: { id: '5603329' } },
    context,
    objectStore,
    problemStore,
    jira: {
      confluencePage: async () => ({ id: '5603329', title: 'API Gateway 504 排查手册', text: '   ', url: '/wiki/5603329' }),
    },
    enqueueIngest: async () => {
      queued += 1;
    },
  });
  const stored = JSON.parse(await objectStore.get('csi-wiki-corpus'));

  assert.equal(failed.kept, true);
  assert.equal(empty.kept, true);
  assert.equal(queued, 0);
  assert.equal(stored.raw.find((item) => item.id === 'confluence-5603329').text, '订单 API 返回 HTTP 504。');
});
```

**Step 2: Run test to verify it fails**

Run: `npm test`

Expected: FAIL，若实现仍会覆盖或抛错。

**Step 3: Write minimal implementation**

`confluencePage` 抛错、返回空、或 `normalizeConfluenceDocument` 失败时，不调用 `saveKnownDocument`，不改 corpus，返回 `{ ignored: false, kept: true }`。

**Step 4: Run test to verify it passes**

Run: `npm test`

Expected: PASS

---

### Task 5: 队列失败时旧库不动

**Files:**
- Modify: `customer-service-intelligence/src/readModel.js`
- Test: `customer-service-intelligence/src/readModel.test.js`

**Step 1: Write the failing test**

沿用 Task 3 的入库准备。事件处理时：

```javascript
enqueueIngest: async () => {
  throw new Error('queue unavailable');
},
```

断言：

```javascript
assert.equal(result.queued, false);
assert.equal(waiting.status, 'failed');
assert.equal(stored.raw.find((item) => item.id === 'confluence-5603329').text, '订单 API 返回 HTTP 504。');
assert.equal(view.savedDocuments.find((item) => item.id === 'confluence-5603329').status, 'failed');
```

`view` 用 `handlers.getKnowledgeIntelligence({ context })` 读取。

**Step 2: Run test to verify it fails**

Run: `npm test`

Expected: FAIL，失败后状态不是 `failed`，或 corpus 已被改写。

**Step 3: Write minimal implementation**

`enqueueIngest` 抛错或没有这个函数时，把该文档标成 `failed`，返回 `{ queued: false }`。不要调用 `runCompile`。

**Step 4: Run test to verify it passes**

Run: `npm test`

Expected: PASS

---

### Task 6: 回收站和删除会拿掉原文并重写

**Files:**
- Modify: `customer-service-intelligence/src/readModel.js`
- Test: `customer-service-intelligence/src/readModel.test.js`

**Step 1: Write the failing test**

入库一篇 Confluence 后分别发送：

```javascript
{ eventType: 'avi:confluence:trashed:page', content: { id: '5603329' } }
{ eventType: 'avi:confluence:deleted:page', content: { id: '5603329' } }
```

断言：

```javascript
assert.equal(stored.raw.some((item) => item.id === 'confluence-5603329'), false);
assert.equal(stored.pages.some((page) => page.pageId === 'sources/confluence-5603329'), false);
assert.equal(await objectStore.get('knowledge-base/raw/confluence-5603329.md'), undefined);
assert.deepEqual(JSON.parse(await objectStore.get('csi-wiki-confluence-restore')).pageIds, ['5603329']);
assert.equal(stored.trigger, 'delete');
```

再加一条失败用例：让 `runCompile` 依赖的 `objectStore.put` 在写 corpus 时抛错，或传入会失败的 store。更简单的做法是先让 corpus 存在，再把 `handleConfluencePageEvent` 的 `problemStore.list` 换成抛错，确认：

```javascript
assert.equal(failed.removed, false);
assert.equal(corpus.raw.some((item) => item.id === 'confluence-5603329'), true);
assert.equal(await objectStore.get('csi-wiki-confluence-restore'), null);
```

若 `runCompile` 内部吞掉了 `problemStore.list` 错误，就改 `objectStore.put`，只在 key 为 `csi-wiki-corpus` 时抛错。

**Step 2: Run test to verify it fails**

Run: `npm test`

Expected: FAIL，删除事件还没有拿掉原文。

**Step 3: Write minimal implementation**

新增存储键：

```javascript
const WIKI_CONFLUENCE_RESTORE_KEY = 'csi-wiki-confluence-restore';
```

`trashed` / `deleted` 时：

1. 若文档正在 `processing`，先返回 `{ removed: false }`，不写恢复名单。
2. 走与 `deleteKnowledgeSource` 相同的拿掉和 `runCompile(..., { trigger: 'delete', omitIds: [documentId] })`。
3. 确认 corpus 里已经没有该 id 后，把 `pageId` 写入恢复名单。
4. 重写失败则不写恢复名单，返回 `{ removed: false }`。

恢复名单格式：

```javascript
{ pageIds: ['5603329'] }
```

同一 id 不重复写入。

**Step 4: Run test to verify it passes**

Run: `npm test`

Expected: PASS

---

### Task 7: 从回收站恢复后自动抓回

**Files:**
- Modify: `customer-service-intelligence/src/readModel.js`
- Test: `customer-service-intelligence/src/readModel.test.js`

**Step 1: Write the failing test**

先按 Task 6 把页面删进恢复名单，再发送：

```javascript
{ eventType: 'avi:confluence:restored:page', content: { id: '5603329' } }
```

`confluencePage` 返回原文。事件处理后立刻断言已排队；再调用 `ingestQueuedKnowledge(..., { trigger: 'confluence' })`。

断言：

```javascript
assert.equal(result.queued, true);
assert.equal(stored.raw.find((item) => item.id === 'confluence-5603329').text, '订单 API 返回 HTTP 504。');
assert.deepEqual(JSON.parse(await objectStore.get('csi-wiki-confluence-restore')).pageIds, []);
```

另写一条：恢复名单里没有的页面，`restored` 事件 `ignored === true`，且不调用 `confluencePage`。

再写一条：恢复时 `confluencePage` 抛错，页面仍留在恢复名单，corpus 里没有这篇。

**Step 2: Run test to verify it fails**

Run: `npm test`

Expected: FAIL，恢复事件仍被忽略。

**Step 3: Write minimal implementation**

`handleConfluencePageEvent` 在判断 known 时，把恢复名单里的 `pageId` 也算进去。

`restored` 且 id 在恢复名单中：重新抓取；成功则按 Task 3 排队 Ingest；Ingest 成功后再从名单去掉。抓取失败则名单不动。

`ingestQueuedKnowledge` 在确认 corpus 已有该 confluence 文档后，从恢复名单删除对应 pageId。

**Step 4: Run test to verify it passes**

Run: `npm test`

Expected: PASS

---

### Task 8: 已在库中的页面，手动再抓到变化后自动 Ingest

**Files:**
- Modify: `customer-service-intelligence/src/readModel.js`
- Modify: `customer-service-intelligence/src/frontend/KnowledgeIntelligence.jsx`
- Modify: `customer-service-intelligence/locales/zh-CN.json`
- Modify: `customer-service-intelligence/locales/en-US.json`
- Test: `customer-service-intelligence/src/readModel.test.js`

**Step 1: Write the failing test**

保留现有测试 `fetching a confluence page already in the library says it is already there`。

新增：

```javascript
test('fetching an in-library confluence page whose text changed queues ingest', async () => {
  // 先抓取并 Ingest 旧正文
  // 再把 confluencePage 改成新正文
  const again = await handlers.fetchConfluencePage({ context, payload: { id: '5603329' } });
  assert.equal(again.confluenceAlreadyInLibrary, false);
  assert.equal(again.ingestQueued, true);
  assert.equal(
    JSON.parse(await objectStore.get('csi-wiki-uploads')).documents.find((item) => item.id === 'confluence-5603329').status,
    'processing',
  );
});
```

`enqueueIngest` 在这个测试里要能被调用，并记下 trigger 为 `confluence`。

第一次抓取的新页面测试保持不变：仍是 `saved`，不自动 Ingest。

**Step 2: Run test to verify it fails**

Run: `npm test`

Expected: FAIL，手动再抓变化页后仍停在 `saved`。

**Step 3: Write minimal implementation**

`fetchConfluencePage` 在保存成功后：

- 若 corpus 里已有该 id，且标题或正文变了，走与事件更新相同的自动排队。
- 若没变，仍返回 `confluenceAlreadyInLibrary: true`。
- 若是第一次抓取，仍只保存，不排队。

前端：若返回 `ingestQueued`，这一行显示正在加入，不再显示“已保存，请到下面加入”。

语言包可复用 `knowledge.uploadQueued`。若这句仍写“出现在词条里”，先改成“完成后会出现在知识库里”，避免继续用「词条」指这一页。只改这一句和对应英文，不在这次重做知识库目录页。

**Step 4: Run test to verify it passes**

Run: `npm test`

Expected: PASS

---

### Task 9: Ingest 结束后若快照又变了，再排一次

**Files:**
- Modify: `customer-service-intelligence/src/readModel.js`
- Test: `customer-service-intelligence/src/readModel.test.js`

**Step 1: Write the failing test**

```javascript
test('ingest queues again when a confluence snapshot changed during the run', async () => {
  // 入库旧正文
  // 把 uploads 里该页改成更新后的正文，status 为 processing
  // ingestQueuedKnowledge 跑完后，再把 uploads 正文改成第三版
  // 更直接：ingest 过程中让测试在 compile 前后改 uploads
});
```

可操作写法：

1. 入库旧正文。
2. 把 uploads 写成第二版，`processing`。
3. `ingestQueuedKnowledge` 使用的 `objectStore.get` 包一层：第一次读完 corpus 之后，把 uploads 改成第三版。
4. 传入 `enqueueIngest` 计数。
5. 断言 Ingest 结束后 `queued === 1`，且该文档再次成为 `processing`。

**Step 2: Run test to verify it fails**

Run: `npm test`

Expected: FAIL，Ingest 结束后没有再排队。

**Step 3: Write minimal implementation**

`ingestQueuedKnowledge` 在成功写入 corpus 后，重新读取 uploads 和 corpus。若某个 `confluence-*` 文档的标题或正文与 corpus raw 不一致，且状态不是 `processing`，把它标成 `processing` 并 `enqueueIngest('confluence')`。

同一轮只再排一次，避免事件风暴里同步连跑。

**Step 4: Run test to verify it passes**

Run: `npm test`

Expected: PASS

---

### Task 10: 全量测试

**Files:**
- Test: `customer-service-intelligence/package.json`

**Step 1: Run the full suite**

Run: `npm test`

Working directory: `g:\apps\autowiki\customer-service-intelligence`

Expected: 全部通过，0 失败。

**Step 2: Fix any regression before stopping**

若旧测试因为 `enqueueIngest` 现在接收 trigger、或手动再抓变化页会自动排队而失败，只改那些断言，使它们符合已确认设计：第一次抓取仍等待「加入这一篇」；已在库中且正文变化则自动 Ingest。
