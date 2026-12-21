import api, { fetch } from '@forge/api';
import { makeResolver } from '@forge/resolver';
import { createCompilerClient } from './compiler.js';
import { createEmbeddingClient } from './embedder.js';
import { createVectorIndex } from './vectorize.js';
import { createSqlWikiIndex } from './wikiIndex.js';
import { createBitbucketClient } from './bitbucketClient.js';
import { createActionWriter, createJiraClient } from './jiraClient.js';
import { createForgeObjectStore } from './objectStore.js';
import { createSqlProblemStore } from './problemSql.js';
import { recordIntake } from './issueIntake.js';
import { createReadHandlers, handleConfluencePageEvent, ingestQueuedKnowledge, runScheduledLint } from './readModel.js';
import { createRovoActions } from './rovoActions.js';

const jira = createJiraClient();
const jiraAsApp = createJiraClient({
  requestJira: (...args) => api.asApp().requestJira(...args),
  requestConfluence: (...args) => api.asApp().requestConfluence(...args),
});
const bitbucket = createBitbucketClient();
const problemStore = createSqlProblemStore();
const objectStore = createForgeObjectStore();
const embedder = createEmbeddingClient({ fetch, env: process.env });
const vectorIndex = createVectorIndex({ fetch, env: process.env });
const wikiIndex = createSqlWikiIndex();
const model = createCompilerClient({ fetch, env: process.env });

export const onIssueCreated = (event) => recordIntake(problemStore, event, jiraAsApp);

export const onKnowledgeLint = (event) =>
  runScheduledLint({
    context: event?.context?.installContext || event?.context?.installation || event?.context?.cloudId ? event.context : null,
    objectStore,
    model,
  });

export const onWikiIngest = (event, context) =>
  ingestQueuedKnowledge({
    context: backgroundContext(event, context),
    problemStore,
    objectStore,
    embedder,
    vectorIndex,
    wikiIndex,
    model,
    bitbucket,
    enqueueIngest: enqueueWikiIngest,
    trigger: event?.body?.trigger || event?.trigger,
  });

export const onConfluencePageEvent = (event, context) =>
  handleConfluencePageEvent({
    event,
    context: backgroundContext(event, context),
    objectStore,
    jira,
    problemStore,
    enqueueIngest: enqueueWikiIngest,
  });

async function enqueueWikiIngest(trigger = 'upload') {
  const { Queue } = await import('@forge/events');
  await new Queue({ key: 'wiki-ingest' }).push({ body: { trigger } });
}

function backgroundContext(event, context) {
  if (context?.installContext || context?.installation || context?.cloudId) {
    return context;
  }
  if (event?.context?.installContext || event?.context?.installation || event?.context?.cloudId) {
    return event.context;
  }
  return context || null;
}

const readHandlers = createReadHandlers({
  jira,
  bitbucket,
  problemStore,
  objectStore,
  embedder,
  vectorIndex,
  wikiIndex,
  model,
  actionWriter: createActionWriter(jira),
  enqueueIngest: enqueueWikiIngest,
});
const rovo = createRovoActions(readHandlers);

export const handler = makeResolver(readHandlers);
export const rovoReadTicket = (payload, context) => rovo.readTicket(payload, context);
export const rovoReadProblem = (payload, context) => rovo.readProblem(payload, context);
export const rovoSearchWiki = (payload, context) => rovo.searchWiki(payload, context);
