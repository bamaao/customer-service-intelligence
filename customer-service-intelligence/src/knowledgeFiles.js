import { createHash } from 'node:crypto';

export const SCHEMA_KEY = 'knowledge-base/SCHEMA.md';
export const LINT_REPORT_KEY = 'knowledge-base/wiki/lint_report.md';

const SCHEMA_MARKDOWN = `---
page_id: SCHEMA
status: active
---

# 导入契约

一份词条只写一个主题。新的实体、概念或跨文档结论另建词条；同一主题的新证据补进已有词条。

新事实推翻旧结论时，旧正文进入 archive，当前词条改为已复验或被取代，并保留演变说明。

链接只能指向已经写好的词条。巡检会把没有目标的链接、没有入链的词条、对不上原文的引用，以及同名多页记进 lint_report.md。

推断写在综合页，并带原文定位。模型整理和未确认假设都不是已验证事实。
`;

const DELETABLE_SOURCES = new Set(['upload', 'text', 'confluence', 'monitor', 'log', 'external']);

export function libraryFiles(corpus = {}) {
  const rawByKey = new Map((corpus.raw || []).map((document) => [rawKey(document), document]));
  const pageByKey = new Map((corpus.pages || []).map((page) => [wikiKey(page.pageId), page]));
  const catalogOrder = ['knowledge-base/wiki/index.md', 'knowledge-base/wiki/log.md', 'knowledge-base/wiki/lint_report.md'];
  return knowledgeObjects(corpus)
    .map((file) => {
    const raw = rawByKey.get(file.key);
    if (raw) {
      return {
        path: file.key,
        title: raw.title || raw.id,
        folder: 'raw',
        source: raw.source || '',
        id: raw.id,
        deletable: DELETABLE_SOURCES.has(raw.source),
      };
    }
    if (file.key === SCHEMA_KEY) {
      return { path: file.key, title: 'SCHEMA.md', folder: '', source: '', deletable: false };
    }
    if (file.key === LINT_REPORT_KEY) {
      return { path: file.key, title: 'lint_report.md', folder: 'wiki', source: '', deletable: false };
    }
    const page = pageByKey.get(file.key);
    const pageId = page?.pageId || '';
    const folder =
      pageId === 'wiki/index' || pageId === 'wiki/log' || !pageId.includes('/')
        ? 'wiki'
        : `wiki/${pageId.split('/')[0]}`;
    return {
      path: file.key,
      title: page?.title || file.key.split('/').pop(),
      folder,
      source: '',
      pageId,
      deletable: false,
    };
    })
    .sort((left, right) => {
      const leftCatalog = catalogOrder.indexOf(left.path);
      const rightCatalog = catalogOrder.indexOf(right.path);
      if (left.folder === 'wiki' && right.folder === 'wiki' && (leftCatalog !== -1 || rightCatalog !== -1)) {
        return (leftCatalog === -1 ? 99 : leftCatalog) - (rightCatalog === -1 ? 99 : rightCatalog);
      }
      return 0;
    });
}

export function knowledgeObjects(corpus = {}) {
  const objects = [
    { key: SCHEMA_KEY, body: SCHEMA_MARKDOWN },
    { key: LINT_REPORT_KEY, body: lintReport(corpus) },
  ];
  for (const document of corpus.raw || []) {
    objects.push(rawFile(document));
  }
  for (const page of corpus.pages || []) {
    objects.push({ key: wikiKey(page.pageId), body: pageMarkdown(page, corpus.compiledAt) });
  }
  return objects;
}

export function lintReport(corpus = {}) {
  const structural = corpus.lint?.structural || {};
  const broken = structural.brokenLinks || [];
  const orphans = structural.orphans || [];
  const dangling = structural.danglingRaw || [];
  const findings = corpus.lint?.findings || [];
  const ambiguous = ambiguousPages(corpus.pages || []);
  const lines = [
    '# lint_report',
    '',
    `compiled_at: ${corpus.compiledAt || ''}`,
    '',
    '## 断链',
    ...(broken.length ? broken.map((item) => `- ${item.source} -> ${item.target}`) : ['- 无']),
    '',
    '## 零入度孤立词条',
    ...(orphans.length ? orphans.map((pageId) => `- ${pageId}`) : ['- 无']),
    '',
    '## 失效原文引用',
    ...(dangling.length ? dangling.map((item) => `- ${item.pageId} ${item.ref}`) : ['- 无']),
    '',
    '## 同名多页',
    ...(ambiguous.length ? ambiguous.map((item) => `- ${item.title}: ${item.pageIds.join(', ')}`) : ['- 无']),
    '',
    '## 语义发现',
    ...(findings.length
      ? findings.map((item) => `- ${item.kind} ${item.pageIds.join(', ')} ${item.note}`)
      : ['- 无']),
    '',
  ];
  return lines.join('\n');
}

function pageMarkdown(page, compiledAt) {
  const tags = (page.tags || []).join(', ');
  const refs = (page.sourceRefs || []).map((ref) => `  - ${ref}`).join('\n');
  return [
    '---',
    `page_id: ${page.pageId}`,
    `tags: [${tags}]`,
    `status: ${page.status || ''}`,
    `updated_at: ${compiledAt || ''}`,
    'source_refs:',
    refs || '  -',
    '---',
    '',
    String(page.body || ''),
    '',
  ].join('\n');
}

export function rawObjectKey(document) {
  return rawKey(document);
}

export function rawFile(document) {
  return { key: rawKey(document), body: rawMarkdown(document) };
}

function rawMarkdown(document) {
  return [`# ${document.title || document.id}`, '', `locator: ${document.locator || document.id}`, '', String(document.text || ''), ''].join('\n');
}

function wikiKey(pageId) {
  if (pageId === 'wiki/index') {
    return 'knowledge-base/wiki/index.md';
  }
  if (pageId === 'wiki/log') {
    return 'knowledge-base/wiki/log.md';
  }
  const parts = String(pageId || 'page')
    .split('/')
    .map(segment);
  return `knowledge-base/wiki/${parts.join('/')}.md`;
}

function rawKey(document) {
  return `knowledge-base/raw/${segment(document.id || document.locator || 'raw')}.md`;
}

function segment(value) {
  const text = String(value || 'page');
  if (/^[A-Za-z0-9._-]+$/.test(text)) {
    return text;
  }
  const ascii = text.replace(/[^A-Za-z0-9._-]/g, '');
  const hash = createHash('sha256').update(text).digest('hex').slice(0, 8);
  return `${ascii || 'page'}-${hash}`;
}

function ambiguousPages(pages) {
  const byTitle = new Map();
  for (const page of pages) {
    if (!page?.title || page.pageId === 'wiki/index' || page.pageId === 'wiki/log') {
      continue;
    }
    const list = byTitle.get(page.title) || [];
    list.push(page.pageId);
    byTitle.set(page.title, list);
  }
  return [...byTitle.entries()]
    .filter(([, pageIds]) => pageIds.length > 1)
    .map(([title, pageIds]) => ({ title, pageIds }));
}
