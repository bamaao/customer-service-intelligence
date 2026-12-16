import { invokeService } from '@forge/api';
import { makeResolver } from '@forge/resolver';
import { createJiraClient } from './jiraClient.js';
import { createSqlProblemStore } from './problemSql.js';
import { createReadHandlers } from './readModel.js';
import * as sampleData from './sampleData.js';

export const handler = makeResolver(
  createReadHandlers({
    invokeService,
    sampleData,
    jira: createJiraClient(),
    problemStore: createSqlProblemStore(),
  }),
);
