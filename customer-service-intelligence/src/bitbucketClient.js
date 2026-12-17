import api, { route } from '@forge/api';

const KEY_PATTERN = /^[A-Z][A-Z0-9]+-\d+$/i;
const WORKSPACE_LIMIT = 2;
const REPO_LIMIT = 5;
const ITEM_LIMIT = 5;

export function pullRequestQuery(issueKey) {
  if (!KEY_PATTERN.test(String(issueKey ?? ''))) {
    return null;
  }
  return `title ~ "${String(issueKey).replaceAll('"', '')}"`;
}

export function mentionsKey(text, issueKey) {
  if (!KEY_PATTERN.test(String(issueKey ?? ''))) {
    return false;
  }
  const escaped = String(issueKey).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^A-Z0-9])${escaped}(?:[^0-9]|$)`, 'i').test(String(text ?? ''));
}

export function createBitbucketClient({
  requestBitbucket = (...args) => api.asUser().requestBitbucket(...args),
  route: urlRoute = route,
} = {}) {
  return {
    async changes(issueKey) {
      const query = pullRequestQuery(issueKey);
      if (!query) {
        return emptyChanges();
      }
      let workspaces;
      try {
        workspaces = await workspacesFor(requestBitbucket, urlRoute);
      } catch (error) {
        if (unavailable(error)) {
          return emptyChanges();
        }
        throw error;
      }
      const pullRequests = [];
      const commits = [];
      const deployments = [];
      for (const workspace of workspaces) {
        const repositories = await repositoriesFor(requestBitbucket, urlRoute, workspace);
        for (const repository of repositories) {
          if (pullRequests.length < ITEM_LIMIT) {
            pullRequests.push(
              ...(await pullRequestsFor(requestBitbucket, urlRoute, repository, query)).filter((item) =>
                roomFor(pullRequests, item),
              ),
            );
          }
          const matchedCommits = await commitsFor(requestBitbucket, urlRoute, repository, issueKey);
          for (const item of matchedCommits) {
            if (commits.length < ITEM_LIMIT && roomFor(commits, item)) {
              commits.push(item);
            }
          }
          if (deployments.length < ITEM_LIMIT) {
            const hashes = new Set(matchedCommits.map((item) => item.commitHash).filter(Boolean));
            deployments.push(
              ...(await deploymentsFor(requestBitbucket, urlRoute, repository, issueKey, hashes)).filter((item) =>
                roomFor(deployments, item),
              ),
            );
          }
        }
      }
      return {
        pullRequests: pullRequests.slice(0, ITEM_LIMIT),
        commits: commits.slice(0, ITEM_LIMIT),
        deployments: deployments.slice(0, ITEM_LIMIT),
      };
    },
  };
}

function emptyChanges() {
  return { pullRequests: [], commits: [], deployments: [] };
}

function roomFor(items, item) {
  return item?.sourceObjectId && !items.some((existing) => existing.sourceObjectId === item.sourceObjectId);
}

async function workspacesFor(requestBitbucket, urlRoute) {
  const body = await send(requestBitbucket, urlRoute`/2.0/user/permissions/workspaces?pagelen=${WORKSPACE_LIMIT}`);
  return (body?.values ?? [])
    .map((item) => item.workspace?.slug || item.slug)
    .filter((slug) => typeof slug === 'string' && slug)
    .slice(0, WORKSPACE_LIMIT);
}

async function repositoriesFor(requestBitbucket, urlRoute, workspace) {
  try {
    const body = await send(
      requestBitbucket,
      urlRoute`/2.0/repositories/${workspace}?sort=-updated_on&pagelen=${REPO_LIMIT}&role=member`,
    );
    return (body?.values ?? [])
      .map((item) => ({
        workspace,
        slug: item.slug,
        fullName: item.full_name || `${workspace}/${item.slug}`,
      }))
      .filter((item) => item.slug)
      .slice(0, REPO_LIMIT);
  } catch (error) {
    if (unavailable(error)) {
      return [];
    }
    throw error;
  }
}

async function pullRequestsFor(requestBitbucket, urlRoute, repository, query) {
  try {
    const body = await send(
      requestBitbucket,
      urlRoute`/2.0/repositories/${repository.workspace}/${repository.slug}/pullrequests?pagelen=${ITEM_LIMIT}&q=${query}`,
    );
    return (body?.values ?? []).map((item) => ({
      evidenceType: 'pull_request',
      sourceObjectId: `${repository.fullName}#${item.id}`,
      summary: [item.title, item.state].filter(Boolean).join(' · '),
    }));
  } catch (error) {
    if (unavailable(error) || error?.status === 400) {
      return [];
    }
    throw error;
  }
}

async function commitsFor(requestBitbucket, urlRoute, repository, issueKey) {
  try {
    const body = await send(
      requestBitbucket,
      urlRoute`/2.0/repositories/${repository.workspace}/${repository.slug}/commits?pagelen=${ITEM_LIMIT}`,
    );
    return (body?.values ?? [])
      .filter((item) => mentionsKey(item.message, issueKey))
      .map((item) => ({
        evidenceType: 'commit',
        sourceObjectId: `${repository.fullName}@${String(item.hash).slice(0, 12)}`,
        summary: String(item.message ?? '').split('\n')[0],
        commitHash: item.hash,
      }));
  } catch (error) {
    if (unavailable(error)) {
      return [];
    }
    throw error;
  }
}

async function deploymentsFor(requestBitbucket, urlRoute, repository, issueKey, hashes) {
  try {
    const body = await send(
      requestBitbucket,
      urlRoute`/2.0/repositories/${repository.workspace}/${repository.slug}/deployments/?pagelen=${ITEM_LIMIT}`,
    );
    return (body?.values ?? [])
      .filter((item) => deploymentMatches(item, issueKey, hashes))
      .map((item) => ({
        evidenceType: 'deployment',
        sourceObjectId: `${repository.fullName}:${item.environment?.name || 'environment'}:${item.uuid}`,
        summary: [item.environment?.name, item.state?.name, item.release?.name].filter(Boolean).join(' · '),
      }));
  } catch (error) {
    if (unavailable(error)) {
      return [];
    }
    throw error;
  }
}

function deploymentMatches(item, issueKey, hashes) {
  const hash = item.release?.commit?.hash;
  if (hash && hashes.has(hash)) {
    return true;
  }
  return [item.release?.name, item.deployable?.name, item.environment?.name].some((value) => mentionsKey(value, issueKey));
}

async function send(requestBitbucket, url) {
  const response = await requestBitbucket(url, { headers: { Accept: 'application/json' } });
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    const error = new Error(`bitbucket returned ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

function unavailable(error) {
  return error?.status === 401 || error?.status === 403 || error?.status === 404;
}
