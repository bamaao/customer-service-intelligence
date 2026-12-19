import assert from 'node:assert/strict';
import { test } from 'node:test';

import { prepareIncidentIndex, projectIncidentView } from './incidentView.js';

const problems = [
  {
    id: 'PRB-1',
    summary: 'Payment API timeout',
    status: 'Investigation',
    tickets: ['SD-1'],
    evidence: [
      { id: 'EV-1', evidenceType: 'incident', sourceObjectId: 'INC-1', summary: 'Pool timeout' },
      { id: 'EV-2', evidenceType: 'bug', sourceObjectId: 'BUG-1', summary: 'Pool change' },
    ],
    hypotheses: [{ id: 'HYP-1', title: 'Pool exhaustion', status: 'Under Investigation' }],
    knowledge: [],
  },
  {
    id: 'PRB-2',
    summary: 'Payment API timeout again',
    status: 'Investigation',
    tickets: ['SD-2'],
    evidence: [{ id: 'EV-3', evidenceType: 'incident', sourceObjectId: 'INC-1', summary: 'Pool timeout again' }],
    hypotheses: [],
    knowledge: [{ id: 'KNW-1', title: 'Timeout note', status: 'Pending review' }],
  },
];

const issues = [
  { key: 'SD-1', summary: 'Payment API timeout', project: 'Payment API', status: 'Open' },
  { key: 'SD-2', summary: 'Payment API timeout again', project: 'Payment API', status: 'Open' },
  { key: 'SD-9', summary: 'Login authentication failed', project: 'Identity', status: 'Open' },
];

test('incident correlation clusters similar tickets and keeps hypotheses unconfirmed', () => {
  const prepared = prepareIncidentIndex(problems, issues);
  const view = projectIncidentView({ ...prepared, problems });
  const payment = view.clusters.find((cluster) => cluster.members.some((member) => member.id === 'SD-1'));

  assert.ok(payment.members.some((member) => member.id === 'SD-2'));
  assert.equal(view.clusters.some((cluster) => cluster.members.some((member) => member.id === 'SD-9')), false);
  assert.equal(JSON.stringify(view).includes('HYP-1'), false);
  assert.equal(JSON.stringify(view).includes('Confirmed'), false);
  assert.equal(view.links.some((link) => link.relation === 'incident_ticket' && link.from === 'SD-1' && link.to === 'INC-1'), true);
  assert.equal(view.links.some((link) => link.relation === 'bug_incident' && link.from === 'BUG-1' && link.to === 'INC-1'), true);
  assert.deepEqual(view.duplicates, [{ id: 'INC-1', evidenceType: 'incident', problemIds: ['PRB-1', 'PRB-2'] }]);
  assert.deepEqual(
    view.timeline.map((item) => item.problemId),
    ['PRB-1', 'PRB-2'],
  );
  assert.equal(view.components.find((item) => item.name === 'Payment API').problemIds.includes('PRB-1'), true);
  assert.equal(view.components.some((item) => item.version), false);
  assert.deepEqual(view.records, [
    { id: 'KNW-1', title: 'Timeout note', status: 'Pending review', problemId: 'PRB-2' },
  ]);
  assert.equal(prepared.graphPayload.edges.some((edge) => edge.relation === 'incident_ticket'), true);
  assert.ok(payment.terms.includes('payment'));
  assert.ok(payment.terms.includes('timeout'));
});

test('similar clusters stay apart when the titles do not share distinctive words', () => {
  const prepared = prepareIncidentIndex([], [
    { key: 'ITO-1', summary: 'High memory usage on user-authentication service in production' },
    { key: 'ITO-2', summary: 'API timeout on checkout service in production' },
    { key: 'CLSD-1', summary: 'Sanctions screening question' },
    { key: 'FAC-1', summary: 'Elevator maintenance request' },
  ]);
  const view = projectIncidentView({ ...prepared, problems: [] });
  const together = (left, right) =>
    view.clusters.some(
      (cluster) =>
        cluster.members.some((member) => member.id === left) &&
        cluster.members.some((member) => member.id === right),
    );

  assert.equal(together('ITO-1', 'ITO-2'), false);
  assert.equal(together('ITO-1', 'CLSD-1'), false);
  assert.equal(together('CLSD-1', 'FAC-1'), false);
  assert.equal(view.clusters.length, 0);
});

test('a ticket recorded as its own incident is the same object, and projects group the queue', () => {
  const recorded = [
    {
      id: 'PRB-ITS-6263',
      summary: 'Mailbox quota',
      tickets: ['ITS-6263'],
      evidence: [{ id: 'EV-1', evidenceType: 'incident', sourceObjectId: 'ITS-6263', summary: 'Mailbox quota' }],
      knowledge: [],
    },
  ];
  const prepared = prepareIncidentIndex(recorded, [
    { key: 'ITS-6263', summary: 'Mailbox quota', project: 'IT Service' },
    { key: 'ITO-1', summary: 'Disk full on the build agent', project: 'IT Operations' },
  ]);
  const view = projectIncidentView({ ...prepared, problems: recorded });
  const link = view.links.find((item) => item.from === 'ITS-6263' && item.to === 'ITS-6263');

  assert.equal(link.self, true);
  assert.equal(view.components.find((item) => item.name === 'IT Service').tickets.includes('ITS-6263'), true);
  assert.equal(view.components.find((item) => item.name === 'IT Operations').tickets.includes('ITO-1'), true);
});
