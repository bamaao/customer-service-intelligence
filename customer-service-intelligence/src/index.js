import { invokeService } from '@forge/api';
import { makeResolver } from '@forge/resolver';
import { createReadHandlers } from './readModel.js';
import * as sampleData from './sampleData.js';

export const handler = makeResolver(createReadHandlers({ invokeService, sampleData }));
