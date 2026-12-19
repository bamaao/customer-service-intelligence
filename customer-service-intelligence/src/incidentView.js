import { buildIndexPayload, similarClusters } from './retrievalIndex.js';

export const INCIDENT_INDEX_ID = 'corpus';

export function prepareIncidentIndex(problems = [], issues = []) {
  const documents = corpusDocuments(problems, issues);
  return {
    documents,
    vectorPayload: buildIndexPayload('vector', documents),
    graphPayload: buildIndexPayload('graph', documents),
  };
}

export function projectIncidentView({ vectorPayload, graphPayload, problems = [] }) {
  const clusters = similarClusters(vectorPayload?.entries || []);
  const links = (graphPayload?.edges || [])
    .filter((edge) => edge.relation === 'incident_ticket' || edge.relation === 'bug_incident')
    .map((edge) => ({
      from: edge.from,
      to: edge.to,
      relation: edge.relation,
      ...(edge.from === edge.to ? { self: true } : {}),
      ...(edge.problemId ? { problemId: edge.problemId } : {}),
    }))
    .sort((left, right) =>
      `${left.relation}:${left.from}:${left.to}`.localeCompare(`${right.relation}:${right.from}:${right.to}`),
    );
  return {
    metrics: [
      { key: 'incidents', label: 'incident.metricIncidents', value: timelineFrom(problems).length },
      { key: 'clusters', label: 'incident.metricClusters', value: clusters.length },
      { key: 'links', label: 'incident.metricLinks', value: links.length },
    ],
    clusters,
    links,
    duplicates: findDuplicates(problems),
    timeline: timelineFrom(problems),
    components: componentsFrom(graphPayload?.edges || [], problems),
    records: recordsFrom(problems),
  };
}

function corpusDocuments(problems, issues) {
  const edges = incidentEdges(problems, issues);
  const links = new Map();
  for (const edge of edges) {
    const list = links.get(edge.from) || [];
    list.push({
      id: edge.to,
      relation: edge.relation,
      ...(edge.problemId ? { problemId: edge.problemId } : {}),
    });
    links.set(edge.from, list);
  }
  const documents = [];
  const seen = new Set();
  const add = (document) => {
    if (!document.id || seen.has(document.id)) {
      return;
    }
    seen.add(document.id);
    documents.push({
      ...document,
      ...(links.has(document.id) ? { linksTo: links.get(document.id) } : {}),
    });
  };
  for (const issue of issues) {
    add({
      id: issue.key,
      source: 'jsm_ticket',
      title: issue.summary || issue.key,
      text: issue.summary || issue.key,
    });
  }
  for (const problem of problems) {
    add({
      id: problem.id,
      source: 'problem',
      title: problem.summary || problem.id,
      text: problem.summary || '',
    });
    for (const ticket of problem.tickets || []) {
      add({
        id: ticket,
        source: 'jsm_ticket',
        title: problem.summary || ticket,
        text: `${problem.summary || ''} ${ticket}`,
      });
    }
    for (const item of problem.evidence || []) {
      if (!item.sourceObjectId || item.evidenceType === 'hypothesis') {
        continue;
      }
      add({
        id: item.sourceObjectId,
        source: item.evidenceType,
        title: item.sourceObjectId,
        text: item.summary || '',
      });
    }
  }
  for (const edge of edges) {
    add({
      id: edge.to,
      source: edge.targetSource || 'related',
      title: edge.toTitle || edge.to,
      text: edge.toTitle || '',
    });
  }
  return documents;
}

function incidentEdges(problems, issues) {
  const edges = [];
  const projectByTicket = new Map();
  for (const issue of issues) {
    if (issue.project) {
      projectByTicket.set(issue.key, issue.project);
      edges.push({
        from: issue.key,
        to: `component:${issue.project}`,
        relation: 'component',
        toTitle: issue.project,
        targetSource: 'component',
      });
    }
  }
  for (const problem of problems) {
    const incidents = (problem.evidence || []).filter(
      (item) => item.evidenceType === 'incident' && item.sourceObjectId,
    );
    const bugs = (problem.evidence || []).filter((item) => item.evidenceType === 'bug' && item.sourceObjectId);
    for (const ticket of problem.tickets || []) {
      const project = projectByTicket.get(ticket);
      if (project) {
        edges.push({
          from: ticket,
          to: `component:${project}`,
          relation: 'component',
          toTitle: project,
          targetSource: 'component',
          problemId: problem.id,
        });
      }
      for (const incident of incidents) {
        edges.push({
          from: ticket,
          to: incident.sourceObjectId,
          relation: 'incident_ticket',
          problemId: problem.id,
          toTitle: incident.sourceObjectId,
          targetSource: 'incident',
        });
      }
    }
    for (const bug of bugs) {
      for (const incident of incidents) {
        edges.push({
          from: bug.sourceObjectId,
          to: incident.sourceObjectId,
          relation: 'bug_incident',
          problemId: problem.id,
          toTitle: incident.sourceObjectId,
          targetSource: 'incident',
        });
      }
    }
  }
  const seen = new Set();
  return edges.filter((edge) => {
    const key = `${edge.from}|${edge.relation}|${edge.to}|${edge.problemId || ''}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function componentsFrom(edges, problems) {
  const grouped = new Map();
  for (const edge of edges) {
    if (edge.relation !== 'component') {
      continue;
    }
    const name = String(edge.to).startsWith('component:') ? edge.to.slice('component:'.length) : edge.to;
    const current = grouped.get(name) || { name, tickets: [], problemIds: [] };
    if (!current.tickets.includes(edge.from)) {
      current.tickets.push(edge.from);
    }
    grouped.set(name, current);
  }
  for (const component of grouped.values()) {
    for (const problem of problems) {
      if ((problem.tickets || []).some((ticket) => component.tickets.includes(ticket))) {
        if (!component.problemIds.includes(problem.id)) {
          component.problemIds.push(problem.id);
        }
      }
    }
    component.tickets.sort();
    component.problemIds.sort();
  }
  return [...grouped.values()].sort((left, right) => left.name.localeCompare(right.name));
}

function findDuplicates(problems) {
  const groups = new Map();
  for (const problem of problems) {
    for (const item of problem.evidence || []) {
      if (!item.sourceObjectId || (item.evidenceType !== 'incident' && item.evidenceType !== 'bug')) {
        continue;
      }
      const key = `${item.evidenceType}:${item.sourceObjectId}`;
      const current = groups.get(key) || {
        id: item.sourceObjectId,
        evidenceType: item.evidenceType,
        problemIds: [],
      };
      if (!current.problemIds.includes(problem.id)) {
        current.problemIds.push(problem.id);
      }
      groups.set(key, current);
    }
  }
  return [...groups.values()]
    .filter((group) => group.problemIds.length > 1)
    .map((group) => ({ ...group, problemIds: [...group.problemIds].sort() }))
    .sort((left, right) => left.id.localeCompare(right.id));
}

function timelineFrom(problems) {
  const rows = [];
  const ordered = [...problems].sort((left, right) => String(left.id).localeCompare(String(right.id)));
  for (const problem of ordered) {
    for (const item of problem.evidence || []) {
      if (item.evidenceType !== 'incident' || !item.sourceObjectId) {
        continue;
      }
      rows.push({
        id: item.sourceObjectId,
        summary: item.summary || '',
        problemId: problem.id,
      });
    }
  }
  return rows;
}

function recordsFrom(problems) {
  const rows = [];
  const ordered = [...problems].sort((left, right) => String(left.id).localeCompare(String(right.id)));
  for (const problem of ordered) {
    const hasIncident = (problem.evidence || []).some((item) => item.evidenceType === 'incident');
    if (!hasIncident) {
      continue;
    }
    for (const item of problem.knowledge || []) {
      rows.push({
        id: item.id,
        title: item.title,
        status: item.status,
        problemId: problem.id,
      });
    }
  }
  return rows;
}
