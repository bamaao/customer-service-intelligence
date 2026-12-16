import { invokeService } from '@forge/api';
import { makeResolver } from '@forge/resolver';
import { createActionWriter, createJiraClient } from './jiraClient.js';
import { createForgeObjectStore } from './objectStore.js';
import { createSqlProblemStore } from './problemSql.js';
import { createReadHandlers } from './readModel.js';
import * as sampleData from './sampleData.js';

const jira = createJiraClient();

export const handler = makeResolver(
  createReadHandlers({
    invokeService,
    sampleData,
    jira,
    problemStore: createSqlProblemStore(),
    objectStore: createForgeObjectStore(),
    actionWriter: createActionWriter(jira),
  }),
);
