import { fetch, invokeService } from '@forge/api';
import { makeResolver } from '@forge/resolver';
import { createCompilerClient } from './compiler.js';
import { createEmbeddingClient } from './embedder.js';
import { createBitbucketClient } from './bitbucketClient.js';
import { createActionWriter, createJiraClient } from './jiraClient.js';
import { createForgeObjectStore } from './objectStore.js';
import { createSqlProblemStore } from './problemSql.js';
import { recordIntake } from './issueIntake.js';
import { compileScheduledKnowledge, createReadHandlers } from './readModel.js';
import * as sampleData from './sampleData.js';

const jira = createJiraClient();
const bitbucket = createBitbucketClient();
const problemStore = createSqlProblemStore();
const objectStore = createForgeObjectStore();
const embedder = createEmbeddingClient({ fetch, env: process.env });
const model = createCompilerClient({ fetch, env: process.env });

export const onIssueCreated = (event) => recordIntake(problemStore, event);

export const onKnowledgeSchedule = (event) =>
  compileScheduledKnowledge({
    context: event?.context?.installContext || event?.context?.installation || event?.context?.cloudId ? event.context : null,
    problemStore,
    objectStore,
    embedder,
    model,
  });

export const handler = makeResolver(
  createReadHandlers({
    invokeService,
    sampleData,
    jira,
    bitbucket,
    problemStore,
    objectStore,
    embedder,
    model,
    actionWriter: createActionWriter(jira),
  }),
);
