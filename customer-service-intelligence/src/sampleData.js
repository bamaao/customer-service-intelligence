const workspaceTickets = [
  {
    key: 'JSM-1024',
    summary: 'API requests keep timing out',
    priority: 'Critical',
    status: 'In analysis',
  },
  {
    key: 'JSM-1025',
    summary: 'Login authentication failed',
    priority: 'High',
    status: 'Open',
  },
  {
    key: 'JSM-1026',
    summary: 'Data sync failed',
    priority: 'Medium',
    status: 'Assigned',
  },
];

const ticketAnalyses = {
  'JSM-1024': {
    key: 'JSM-1024',
    summary: 'API requests keep timing out',
    priority: 'Critical',
    context: [
      { label: 'Customer', value: 'Acme Corp' },
      { label: 'Product', value: 'Payment API' },
      { label: 'Version', value: '3.2.1' },
    ],
    description:
      'The customer reports much slower API responses. Some requests time out and payment traffic is affected.',
    understanding: [
      { label: 'Issue type', value: 'API Performance' },
      { label: 'Component', value: 'Payment Gateway' },
      { label: 'Impact', value: 'Payment requests' },
      { label: 'Primary symptom', value: 'Latency Increase / Timeout' },
      { label: 'Possible link', value: 'Recent release' },
    ],
    evidence: [
      {
        title: 'Similar past tickets',
        detail: 'JSM-982, JSM-991, JSM-1002 · similar symptoms',
      },
      {
        title: 'Linked Jira bug',
        detail: 'BUG-321 · Payment Gateway connection pool',
      },
      {
        title: 'Code change',
        detail: 'PR-188 · Connection Pool Configuration',
      },
      {
        title: 'Knowledge article',
        detail: 'Payment API Timeout Troubleshooting',
      },
    ],
    conclusion: {
      status: 'Hypothesis under review',
      text: 'A recent connection pool configuration change may have exhausted connections and caused API timeouts.',
    },
  },
};

export const getServiceWorkspace = () => ({
  metrics: [
    { key: 'open', label: 'Open tickets', value: 128, tone: 'default' },
    { key: 'high', label: 'High priority', value: 16, tone: 'danger' },
    { key: 'sla', label: 'SLA risk', value: 23, tone: 'warning' },
    { key: 'problems', label: 'Open problems', value: 12, tone: 'default' },
  ],
  tickets: workspaceTickets,
  insight: {
    title: 'Possible related problem',
    summary:
      'Eight tickets in the last 24 hours show similar API timeout symptoms and may share one product component.',
    suggestion: 'Start problem correlation',
  },
});

const linkedTickets = [
  { key: 'JSM-1030', summary: 'Linked to PRB-00128' },
];

const problems = {
  'PRB-00128': {
    id: 'PRB-00128',
    status: 'Investigation',
    tickets: ['JSM-1024', 'JSM-1025', 'JSM-1030'],
    steps: [
      {
        name: 'Problem Understanding',
        status: 'Completed',
        detail: 'Symptoms, customer, product, and version identified',
      },
      {
        name: 'Evidence Collection',
        status: 'Completed',
        detail: 'Past tickets, Jira bugs, pull requests, and Confluence pages retrieved',
      },
      {
        name: 'Problem Correlation',
        status: 'Completed',
        detail: '3 related tickets and 1 possible shared problem found',
      },
      {
        name: 'Root Cause Analysis',
        status: 'In Progress',
        detail: 'Evaluating root-cause hypotheses and their evidence',
      },
      { name: 'Solution Planning', status: 'Pending' },
      { name: 'Resolution Validation', status: 'Pending' },
    ],
    hypotheses: [
      {
        id: 'A',
        title: 'Hypothesis A: connection pool exhaustion',
        likelihood: 'More likely',
        supporting: 'PR-188 configuration change, historical BUG-321, and connection pool alerts.',
        contradicting: 'Production connection pool exhaustion metrics are not available yet.',
      },
      {
        id: 'B',
        title: 'Hypothesis B: database latency',
        supporting: 'Some requests show longer database query times.',
      },
    ],
    recommendedActions: [
      'Check production connection pool metrics',
      'Compare configuration before and after the change',
      'Check for a duplicate Jira bug',
    ],
  },
};

export const getTicketIntelligence = (ticketKey = 'JSM-1024') => {
  const analysis = ticketAnalyses[ticketKey];
  if (analysis) {
    return { found: true, ticket: analysis };
  }

  const known =
    workspaceTickets.find((ticket) => ticket.key === ticketKey) ||
    linkedTickets.find((ticket) => ticket.key === ticketKey);
  if (!known) {
    return { found: false, ticketKey };
  }

  return {
    found: true,
    ticket: {
      key: known.key,
      summary: known.summary,
      priority: known.priority,
      context: [],
      description: '',
      understanding: [],
      evidence: [],
      conclusion: null,
    },
  };
};

const problemShells = {
  'PRB-00112': { id: 'PRB-00112', summary: 'Login authentication failed' },
  'PRB-00105': { id: 'PRB-00105', summary: 'Data sync delay' },
};

const customers = {
  acme: {
    id: 'acme',
    name: 'Acme Corporation',
    segment: 'Enterprise Customer',
    plan: 'Premium Support',
    status: 'Active',
    metrics: [
      { key: 'tickets', label: 'Total tickets', value: 86 },
      { key: 'open', label: 'Unresolved', value: 7 },
      { key: 'problems', label: 'Related problems', value: 3 },
    ],
    products: [
      { name: 'Payment API', version: '3.2.1', status: 'Degraded', tone: 'warning' },
      { name: 'Identity Service', version: '2.8.0', status: 'Healthy', tone: 'success' },
    ],
    recentProblems: [
      { summary: 'API request timeout', problemId: 'PRB-00128' },
      { summary: 'Login authentication failed', problemId: 'PRB-00112' },
      { summary: 'Data sync delay', problemId: 'PRB-00105' },
    ],
    incidents: [
      {
        id: 'INC-204',
        summary: 'Payment Gateway connection pool alert',
        problemId: 'PRB-00128',
      },
    ],
    sla: [
      {
        product: 'Payment API',
        status: 'At risk',
        tone: 'warning',
        basis: 'Timeout tickets recurred this month and have not breached the SLA yet.',
      },
      {
        product: 'Identity Service',
        status: 'Met',
        tone: 'success',
        basis: 'No open timeout or breach tickets this month.',
      },
    ],
    risk: {
      label: 'Needs attention',
      text: 'The customer has repeatedly reported Payment API performance issues. Customer Success should follow up.',
    },
  },
};

export const getProblemResolution = (problemId = 'PRB-00128') => {
  const problem = problems[problemId];
  if (problem) {
    return { found: true, problem };
  }
  const shell = problemShells[problemId];
  if (!shell) {
    return { found: false, problemId };
  }
  return { found: true, problem: shell };
};

export const getKnowledgeIntelligence = () => ({
  metrics: [
    { key: 'entries', label: 'Knowledge entries', value: 2486 },
    { key: 'review', label: 'Pending review', value: 18 },
    { key: 'refresh', label: 'Needs update', value: 32 },
  ],
  pipeline: [
    { name: 'Source Documents', detail: 'Jira / Confluence / Bitbucket' },
    { name: 'Knowledge Compilation', detail: 'Parse documents and extract entities' },
    { name: 'Claim & Evidence Extraction', detail: 'Extract claims and evidence' },
    { name: 'Ontology & Relationship', detail: 'Build knowledge relationships' },
    { name: 'Hybrid Indexing', detail: 'BM25 / Vector / Graph' },
  ],
  updates: [
    {
      title: 'API Timeout Troubleshooting',
      source: 'PRB-00128',
      sourceKind: 'problem',
      status: 'Pending review',
      tone: 'warning',
    },
    {
      title: 'Payment Gateway Known Issues',
      source: 'BUG-321',
      sourceKind: 'text',
      status: 'Published',
      tone: 'success',
    },
    {
      title: 'Authentication Failure Guide',
      source: 'JSM-1025',
      sourceKind: 'ticket',
      status: 'Pending compilation',
      tone: 'neutral',
    },
  ],
});

export const getIncidentIntelligence = () => ({
  metrics: [
    { key: 'incidents', label: 'incident.metricIncidents', value: 1 },
    { key: 'clusters', label: 'incident.metricClusters', value: 1 },
    { key: 'links', label: 'incident.metricLinks', value: 2 },
  ],
  clusters: [
    {
      id: 'JSM-1024+JSM-1030',
      members: [
        { id: 'JSM-1024', source: 'jsm_ticket', title: 'incident.sampleTimeout' },
        { id: 'JSM-1030', source: 'jsm_ticket', title: 'incident.sampleTimeout' },
      ],
    },
  ],
  links: [
    { from: 'BUG-321', to: 'INC-204', relation: 'bug_incident', problemId: 'PRB-00128' },
    { from: 'JSM-1024', to: 'INC-204', relation: 'incident_ticket', problemId: 'PRB-00128' },
  ],
  duplicates: [],
  timeline: [
    { id: 'INC-204', summary: 'incident.samplePool', problemId: 'PRB-00128' },
  ],
  components: [{ name: 'Payment API', tickets: ['JSM-1024'], problemIds: ['PRB-00128'] }],
  records: [],
  indexes: [
    { kind: 'vector', storage: 'object-store', connected: false, documents: 0 },
    { kind: 'graph', storage: 'object-store', connected: false, edges: 0 },
  ],
});

export const getCustomer360 = (customerId = 'acme') => {
  const customer = customers[customerId];
  if (!customer) {
    return { found: false, customerId };
  }
  return { found: true, customer };
};
