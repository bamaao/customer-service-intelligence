import React, { useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';
import {
  Box,
  Button,
  Heading,
  Inline,
  List,
  Textfield,
  ListItem,
  Lozenge,
  Pressable,
  SectionMessage,
  SectionMessageAction,
  Spinner,
  Stack,
  Text,
  xcss,
} from '@forge/react';
import { useAppNavigation } from './navigation';
import { useText } from './text';

const STEP_APPEARANCE = {
  Completed: 'success',
  'In Progress': 'warning',
  Pending: 'neutral',
};

const dividerStyles = xcss({
  borderBottomColor: 'color.border',
  borderBottomStyle: 'solid',
  borderBottomWidth: 'border.width',
});

const cardStyles = xcss({
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'radius.medium',
});

const plainStyles = xcss({
  borderBottomStyle: 'none',
});

const StepStatus = ({ status }) => {
  const { text } = useText();
  return <Lozenge appearance={STEP_APPEARANCE[status] || 'neutral'}>{text(status)}</Lozenge>;
};

const ProcessStep = ({ step }) => {
  const { text } = useText();
  if (!step.detail) {
    return (
      <Stack space="space.050">
        <Text weight="semibold">{text(step.name)}</Text>
        <StepStatus status={step.status} />
      </Stack>
    );
  }

  return (
    <Stack space="space.050">
      <Inline spread="space-between" alignBlock="center">
        <Text weight="semibold">{text(step.name)}</Text>
        <StepStatus status={step.status} />
      </Inline>
      <Text size="small" color="color.text.subtle">
        {text(step.detail)}
      </Text>
    </Stack>
  );
};

const EvidenceLine = ({ label, value }) => {
  const { text } = useText();
  return (
    <Inline space="space.0" alignBlock="baseline" shouldWrap>
      <Text weight="semibold">{`${text(label)}${text('common.labelSuffix')}`}</Text>
      <Text>{text(value)}</Text>
    </Inline>
  );
};

const HypothesisCard = ({ hypotheses }) => {
  const { text } = useText();
  return (
    <Box padding="space.200" xcss={cardStyles}>
      <Stack space="space.0">
        {hypotheses.map((hypothesis, index) => (
          <Box
            key={hypothesis.id}
            paddingBlockStart={index > 0 ? 'space.200' : 'space.0'}
            paddingBlockEnd={index < hypotheses.length - 1 ? 'space.200' : 'space.0'}
            xcss={index < hypotheses.length - 1 ? dividerStyles : plainStyles}
          >
            <Stack space="space.100">
              <Inline spread="space-between" alignBlock="center">
                <Text weight="bold">{text(hypothesis.title)}</Text>
                <Inline space="space.100" alignBlock="center">
                  {hypothesis.status ? (
                    <Lozenge appearance={hypothesis.status === 'Confirmed' ? 'success' : 'inprogress'}>
                      {text(hypothesis.status)}
                    </Lozenge>
                  ) : null}
                  {hypothesis.likelihood ? (
                    <Lozenge appearance="warning">{text(hypothesis.likelihood)}</Lozenge>
                  ) : null}
                </Inline>
              </Inline>
              <EvidenceLine label="problem.supporting" value={hypothesis.supporting} />
              {hypothesis.contradicting ? (
                <EvidenceLine label="problem.contradicting" value={hypothesis.contradicting} />
              ) : null}
              {hypothesis.confirmer ? (
                <Text size="small" color="color.text.subtle">
                  {text('problem.confirmedBy', { name: hypothesis.confirmer, basis: hypothesis.confirmationBasis || '' })}
                </Text>
              ) : null}
            </Stack>
          </Box>
        ))}
      </Stack>
    </Box>
  );
};

export const ProblemResolution = ({ problemId }) => {
  const { navigate } = useAppNavigation();
  const { text } = useText();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [notices, setNotices] = useState([]);
  const [ticketKey, setTicketKey] = useState('');
  const [evidenceKind, setEvidenceKind] = useState('bug');
  const [evidenceKey, setEvidenceKey] = useState('');
  const [evidenceSummary, setEvidenceSummary] = useState('');
  const [hypothesisTitle, setHypothesisTitle] = useState('');
  const [impactScope, setImpactScope] = useState('');
  const [confidence, setConfidence] = useState('');
  const [confidenceBasis, setConfidenceBasis] = useState('');
  const [supportingId, setSupportingId] = useState('');
  const [contradictingId, setContradictingId] = useState('');
  const [solutionSummary, setSolutionSummary] = useState('');
  const [validationCriteria, setValidationCriteria] = useState('');
  const [solutionRisk, setSolutionRisk] = useState('');
  const [solutionExecutor, setSolutionExecutor] = useState('');
  const [solutionRollback, setSolutionRollback] = useState('');
  const [validationMethod, setValidationMethod] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionType, setActionType] = useState('jsm_note');
  const [confirmer, setConfirmer] = useState('');
  const [confirmationBasis, setConfirmationBasis] = useState('');
  const [actionTarget, setActionTarget] = useState('');
  const [actionSummary, setActionSummary] = useState('');
  const [supplied, setSupplied] = useState({});
  const [mergeSource, setMergeSource] = useState('');
  const [mergeReason, setMergeReason] = useState('');
  const [splitKeys, setSplitKeys] = useState('');
  const [splitId, setSplitId] = useState('');

  useEffect(() => {
    let active = true;
    setError(null);
    setData(null);
    setNotices([]);

    invoke('getProblemResolution', { problemId })
      .then((result) => {
        if (active) {
          setData(result);
        }
      })
      .catch((caught) => {
        if (!active) {
          return;
        }
        setError(caught instanceof Error ? caught.message : text('problem.couldNotLoad'));
      });

    return () => {
      active = false;
    };
  }, [problemId, reloadKey]);

  const recordNotice = (notice) => {
    setNotices((current) => [...current.filter((item) => item.id !== notice.id), notice]);
  };

  if (error) {
    return (
      <SectionMessage
        appearance="error"
        title={text('problem.unavailable')}
        actions={
          <SectionMessageAction onClick={() => setReloadKey((value) => value + 1)}>
            {text('common.retry')}
          </SectionMessageAction>
        }
      >
        <Text>{error}</Text>
      </SectionMessage>
    );
  }

  if (!data) {
    return <Spinner size="large" label={text('problem.loading')} />;
  }

  const persisted = data.source?.kind === 'sql';
  const reload = () => setReloadKey((value) => value + 1);
  const run = (name, payload) => {
    setActionError('');
    return invoke(name, payload)
      .then((result) => {
        if (result?.reason === 'duplicate_bug') {
          const keys = (result.duplicates || []).map((item) => item.key).join(', ');
          setActionError(text('problem.duplicateBug', { keys }));
          return false;
        }
        if (result?.reason === 'bug_summary_not_searchable') {
          setActionError(text('problem.bugSummaryRequired'));
          return false;
        }
        reload();
        return true;
      })
      .catch((caught) => {
        setActionError(caught instanceof Error ? caught.message : text('problem.actionFailed'));
        return false;
      });
  };

  if (!problemId && Array.isArray(data.problems)) {
    return (
      <Stack space="space.200">
        <Heading size="medium" as="h1">
          {text('nav.problemResolution')}
        </Heading>
        <Text>{text('problem.directoryBody')}</Text>
        {data.problems.length ? (
          <List type="unordered">
            {data.problems.map((item) => (
              <ListItem key={item.id}>
                <Pressable onClick={() => navigate(`/problem-resolution/${encodeURIComponent(item.id)}`)}>
                  <Text color="color.link">{`${item.id} · ${text(item.summary)}`}</Text>
                </Pressable>
              </ListItem>
            ))}
          </List>
        ) : (
          <Text>{text('problem.directoryEmpty')}</Text>
        )}
      </Stack>
    );
  }

  if (data.source?.kind === 'unavailable') {
    const choose = data.reason === 'problem_id_required';
    return (
      <SectionMessage
        appearance="warning"
        title={text(choose ? 'problem.chooseTitle' : 'workspace.blockedTitle')}
        actions={
          <SectionMessageAction onClick={() => navigate('/service-workspace')}>
            {text('common.backToWorkspace')}
          </SectionMessageAction>
        }
      >
        <Text>
          {choose ? text('problem.chooseBody') : text(`workspace.blocked.${data.reason}`)}
        </Text>
      </SectionMessage>
    );
  }

  if (!data.found) {
    return (
      <SectionMessage
        appearance="warning"
        title={text('problem.notFound')}
        actions={
          persisted ? (
            <SectionMessageAction
              onClick={() => invoke('openProblem', { problemId: data.problemId || problemId }).then(reload)}
            >
              {text('problem.open')}
            </SectionMessageAction>
          ) : (
            <SectionMessageAction onClick={() => navigate('/service-workspace')}>
              {text('common.backToWorkspace')}
            </SectionMessageAction>
          )
        }
      >
        <Text>
          {persisted
            ? text('problem.openBody', { id: data.problemId || problemId })
            : text('common.notFound', { id: data.problemId || problemId })}
        </Text>
      </SectionMessage>
    );
  }

  const problem = data.problem;
  if (!problem.steps) {
    return (
      <Stack space="space.200">
        <Heading size="medium" as="h1">
          {text('problem.heading', { id: problem.id })}
        </Heading>
        <SectionMessage appearance="information" title={text('problem.notStarted')}>
          <Text>
            {problem.summary
              ? text('problem.linkedWithSummary', { summary: text(problem.summary) })
              : text('problem.linkedWithoutSummary')}
          </Text>
        </SectionMessage>
      </Stack>
    );
  }

  const evidenceTicket = problem.tickets[0];

  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Inline spread="space-between" alignBlock="center">
          <Heading size="medium" as="h1">
            {text('problem.heading', { id: problem.id })}
          </Heading>
          <Inline space="space.100" alignBlock="center">
            <Lozenge appearance="information">{text(problem.status)}</Lozenge>
            {persisted &&
            problem.status !== 'Closed' &&
            problem.knowledge?.some((item) => item.status === 'Published' && item.body) ? (
              <Button appearance="primary" onClick={() => run('closeProblem', { problemId })}>
                {text('problem.close')}
              </Button>
            ) : null}
          </Inline>
        </Inline>
        <Inline space="space.050" alignBlock="center" shouldWrap>
          <Text color="color.text.subtle">{text('problem.relatedTickets')}</Text>
          {problem.tickets.map((ticketKey, index) => (
            <Inline key={ticketKey} space="space.0" alignBlock="center">
              {index > 0 ? <Text color="color.text.subtle">, </Text> : null}
              <Pressable onClick={() => navigate(`/ticket-intelligence/${ticketKey}`)}>
                <Text color="color.link">{ticketKey}</Text>
              </Pressable>
            </Inline>
          ))}
        </Inline>
      </Stack>

      {problem.understanding?.length ? (
        <Stack space="space.100">
          <Heading size="small" as="h2">
            {text('problem.understanding')}
          </Heading>
          <List type="unordered">
            {problem.understanding.map((item) => (
              <ListItem key={item.label}>
                <Inline space="space.100" alignBlock="center" shouldWrap>
                  <Text weight="semibold">{`${text(item.label)}${text('common.labelSuffix')}`}</Text>
                  <Text>{item.value}</Text>
                  {item.basis ? (
                    <Text size="small" color="color.text.subtlest">
                      {text(item.basis)}
                    </Text>
                  ) : null}
                </Inline>
              </ListItem>
            ))}
          </List>
        </Stack>
      ) : null}

      {problem.context?.length ? (
        <Stack space="space.100">
          <Heading size="small" as="h2">
            {text('problem.context')}
          </Heading>
          <List type="unordered">
            {problem.context.map((item) => (
              <ListItem key={item.label}>
                <Inline space="space.100" alignBlock="center" shouldWrap>
                  <Text weight="semibold">{`${text(item.label)}${text('common.labelSuffix')}`}</Text>
                  <Text>{item.value}</Text>
                  <Text size="small" color="color.text.subtlest">
                    {text(item.basis)}
                  </Text>
                </Inline>
              </ListItem>
            ))}
          </List>
        </Stack>
      ) : null}

      <Box xcss={dividerStyles} paddingBlockEnd="space.200">
        <Stack space="space.150">
          <Heading size="small" as="h2">
            {text('problem.process')}
          </Heading>
          <List type="ordered">
            {problem.steps.map((step) => (
              <ListItem key={step.name}>
                <ProcessStep step={step} />
              </ListItem>
            ))}
          </List>
        </Stack>
      </Box>

      {(problem.audit || []).length ? (
        <Stack space="space.150">
          <Heading size="small" as="h2">
            {text('problem.timeline')}
          </Heading>
          <List type="ordered">
            {problem.audit.map((item) => (
              <ListItem key={item.id}>
                <Text>{item.action ? `${item.action}: ${text(item.summary)}` : text(item.summary)}</Text>
              </ListItem>
            ))}
          </List>
        </Stack>
      ) : null}

      {problem.investigation ? (
        <Stack space="space.150">
          <Heading size="small" as="h2">
            {text('problem.investigation')}
          </Heading>
          <Text>{text(`problem.investigationStatus.${problem.investigation.status}`)}</Text>
          {problem.investigation.hold === 'paused' ? <Text>{text('problem.investigationPaused')}</Text> : null}
          {problem.investigation.traceId ? (
            <Text size="small" color="color.text.subtle">
              {text('problem.trace', { id: problem.investigation.traceId })}
            </Text>
          ) : null}
          {(problem.investigation.tasks || []).map((task) => (
            <Inline key={task.id} space="space.100" alignBlock="center" shouldWrap>
              <Text>
                {text('problem.investigationTask', {
                  id: task.id,
                  type: text(`problem.investigationTaskType.${task.taskType}`),
                  status: text(`problem.investigationTaskStatus.${task.status}`),
                })}
              </Text>
              {persisted && task.status !== 'Completed' && task.status !== 'DeadLetter' && task.status !== 'Cancelled' ? (
                <Button appearance="subtle" onClick={() => run('cancelInvestigationTask', { problemId, taskId: task.id })}>
                  {text('problem.cancelTask')}
                </Button>
              ) : null}
            </Inline>
          ))}
          {persisted ? (
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Button
                appearance="primary"
                isDisabled={problem.investigation.hold === 'paused' || problem.investigation.hold === 'cancelled'}
                onClick={() => run('advanceInvestigation', { problemId })}
              >
                {text('problem.advanceInvestigation')}
              </Button>
              <Button appearance="subtle" onClick={() => run('replanInvestigation', { problemId })}>
                {text('problem.replanInvestigation')}
              </Button>
              {problem.investigation.hold === 'paused' ? (
                <Button appearance="subtle" onClick={() => run('resumeInvestigation', { problemId })}>
                  {text('problem.resumeInvestigation')}
                </Button>
              ) : (
                <Button appearance="subtle" onClick={() => run('pauseInvestigation', { problemId })}>
                  {text('problem.pauseInvestigation')}
                </Button>
              )}
              <Button appearance="subtle" onClick={() => run('cancelInvestigation', { problemId })}>
                {text('problem.cancelInvestigation')}
              </Button>
            </Inline>
          ) : null}
          {persisted ? (
            <Stack space="space.100">
              <Heading size="small" as="h3">
                {text('problem.merge')}
              </Heading>
              <Textfield value={mergeSource} placeholder={text('problem.mergeSource')} onChange={(event) => setMergeSource(event.target.value)} />
              <Textfield value={mergeReason} placeholder={text('problem.mergeReason')} onChange={(event) => setMergeReason(event.target.value)} />
              <Button
                appearance="subtle"
                onClick={() =>
                  run('mergeProblems', { problemId, sourceProblemId: mergeSource.trim(), reason: mergeReason.trim() })
                }
              >
                {text('problem.mergeAction')}
              </Button>
              <Heading size="small" as="h3">
                {text('problem.split')}
              </Heading>
              <Textfield value={splitKeys} placeholder={text('problem.splitKeys')} onChange={(event) => setSplitKeys(event.target.value)} />
              <Textfield value={splitId} placeholder={text('problem.splitId')} onChange={(event) => setSplitId(event.target.value)} />
              <Button
                appearance="subtle"
                onClick={() =>
                  run('splitProblem', {
                    problemId,
                    ticketKeys: splitKeys
                      .split(',')
                      .map((item) => item.trim())
                      .filter(Boolean),
                    newProblemId: splitId.trim(),
                  })
                }
              >
                {text('problem.splitAction')}
              </Button>
            </Stack>
          ) : null}
        </Stack>
      ) : null}

      {problem.gaps?.length ? (
        <Stack space="space.150">
          <Heading size="small" as="h2">
            {text('problem.gaps')}
          </Heading>
          {persisted &&
          problem.gaps.some(
            (gap) => gap.status === 'Open' && gap.kind !== 'human_confirmation' && gap.kind !== 'request_information',
          ) ? (
            <Button appearance="primary" onClick={() => run('searchOpenGaps', { problemId })}>
              {text('problem.searchOpenGaps')}
            </Button>
          ) : null}
          {problem.gaps.map((gap) => {
            const pending = (problem.gapHits || []).filter((hit) => hit.gapId === gap.id && hit.decision === 'pending');
            return (
              <Stack key={gap.id} space="space.100">
                <Text>{text(gap.detail)}</Text>
                {persisted && gap.status === 'Open' && gap.kind === 'request_information' ? (
                  <Inline space="space.100" alignBlock="center" shouldWrap>
                    <Textfield
                      value={supplied[gap.id] || ''}
                      placeholder={text(gap.label)}
                      onChange={(event) => setSupplied((current) => ({ ...current, [gap.id]: event.target.value }))}
                    />
                    <Button
                      appearance="primary"
                      onClick={() => {
                        const value = (supplied[gap.id] || '').trim();
                        if (!value) {
                          return;
                        }
                        run('supplyProblemField', { problemId, label: gap.label, value }).then(() => {
                          setSupplied((current) => ({ ...current, [gap.id]: '' }));
                        });
                      }}
                    >
                      {text('problem.supplyField')}
                    </Button>
                  </Inline>
                ) : null}
                {persisted && gap.status === 'Open' && gap.kind !== 'human_confirmation' && gap.kind !== 'request_information' ? (
                  <Button appearance="default" onClick={() => run('searchProblemGap', { problemId, gapId: gap.id })}>
                    {text('problem.searchGap')}
                  </Button>
                ) : null}
                {pending.map((hit) => (
                  <Inline key={hit.id} space="space.100" alignBlock="center" shouldWrap>
                    <Text>{text('problem.pendingHit', { id: hit.sourceObjectId, summary: hit.summary })}</Text>
                    <Button
                      appearance="primary"
                      onClick={() => run('decideProblemGap', { problemId, hitId: hit.id, accept: true })}
                    >
                      {text('problem.recordHit')}
                    </Button>
                    <Button
                      appearance="subtle"
                      onClick={() => run('decideProblemGap', { problemId, hitId: hit.id, accept: false })}
                    >
                      {text('problem.declineHit')}
                    </Button>
                  </Inline>
                ))}
              </Stack>
            );
          })}
        </Stack>
      ) : null}

      {problem.graph?.edges?.length ? (
        <Stack space="space.150">
          <Heading size="small" as="h2">
            {text('problem.graph')}
          </Heading>
          <List type="unordered">
            {problem.graph.edges.map((edge) => (
              <ListItem key={`${edge.from}-${edge.relation}-${edge.to}`}>
                <Text>
                  {text('problem.graphEdge', {
                    from: edge.from,
                    relation: text(`problem.relation.${edge.relation}`),
                    to: edge.to,
                  })}
                </Text>
              </ListItem>
            ))}
          </List>
        </Stack>
      ) : null}

      {problem.relationships?.length ? (
        <Stack space="space.150">
          <Heading size="small" as="h2">
            {text('problem.relationships')}
          </Heading>
          <List type="unordered">
            {problem.relationships.map((item) => (
              <ListItem key={item.id}>
                <Text>
                  {text('problem.relationItem', {
                    relation: text(`problem.relation.${item.relation}`),
                    to: item.toId,
                  })}
                </Text>
              </ListItem>
            ))}
          </List>
        </Stack>
      ) : null}

      {problem.evidence?.length ? (
        <Stack space="space.150">
          <Heading size="small" as="h2">
            {text('problem.evidenceSources')}
          </Heading>
          <List type="unordered">
            {problem.evidence.map((item) => (
              <ListItem key={item.id}>
                <Stack space="space.050">
                  <Text>
                    {text('problem.evidenceItem', {
                      id: item.id,
                      kind: text(`problem.evidenceKind.${item.evidenceType}`),
                      source: item.sourceObjectId,
                      summary: text(item.summary),
                    })}
                  </Text>
                  {item.collectedAt ? (
                    <Text size="small" color="color.text.subtlest">
                      {`${item.collectedAt}${item.permissionBasis ? ` · ${item.permissionBasis}` : ''}${item.sourceLocator ? ` · ${item.sourceLocator}` : ''}`}
                    </Text>
                  ) : null}
                </Stack>
              </ListItem>
            ))}
          </List>
        </Stack>
      ) : null}

      {problem.hypotheses?.length ? (
        <Stack space="space.150">
          <Heading size="small" as="h2">
            {text('problem.hypotheses')}
          </Heading>
          <HypothesisCard hypotheses={problem.hypotheses} />
        </Stack>
      ) : null}

      {problem.plans?.length ? (
        <Stack space="space.150">
          <Heading size="small" as="h2">
            {text('problem.solutions')}
          </Heading>
          {problem.plans.map((plan) => (
            <Box key={plan.id} padding="space.200" xcss={cardStyles}>
              <Stack space="space.100">
                <Inline spread="space-between" alignBlock="center">
                  <Text weight="semibold">{text(plan.summary)}</Text>
                  <Lozenge appearance={plan.validationStatus === 'Failed' ? 'removed' : 'inprogress'}>
                    {text(plan.validationStatus)}
                  </Lozenge>
                </Inline>
                <Text>
                  {text('problem.validationCriteria', { criteria: text(plan.validationCriteria) })}
                </Text>
                {plan.risk ? <Text>{text('problem.planRisk', { risk: text(plan.risk) })}</Text> : null}
                {plan.executor ? <Text>{text('problem.planExecutor', { executor: text(plan.executor) })}</Text> : null}
                {plan.rollback ? <Text>{text('problem.planRollback', { rollback: text(plan.rollback) })}</Text> : null}
                {plan.validationMethod ? (
                  <Text>{text('problem.method.' + plan.validationMethod)}</Text>
                ) : null}
                {persisted && plan.validationStatus !== 'Passed' ? (
                  <Stack space="space.100">
                    <Inline space="space.100" shouldWrap>
                      {['support_confirmation', 'customer_confirmation', 'test_result'].map((method) => (
                        <Button
                          key={method}
                          appearance={validationMethod === method ? 'primary' : 'default'}
                          onClick={() => setValidationMethod(method)}
                        >
                          {text('problem.method.' + method)}
                        </Button>
                      ))}
                    </Inline>
                    <Inline space="space.100" shouldWrap>
                      {[
                        ['Passed', 'problem.validationPassed', 'primary'],
                        ['Failed', 'problem.validationFailed', 'warning'],
                        ['Inconclusive', 'problem.validationInconclusive', 'default'],
                        ['Requires Human Review', 'problem.validationReview', 'default'],
                      ].map(([result, label, appearance]) => (
                        <Button
                          key={result}
                          appearance={appearance}
                          onClick={() => {
                            if (!validationMethod) {
                              setActionError(text('problem.methodRequired'));
                              return;
                            }
                            run('recordProblemValidation', {
                              problemId,
                              planId: plan.id,
                              result,
                              method: validationMethod,
                            });
                          }}
                        >
                          {text(label)}
                        </Button>
                      ))}
                    </Inline>
                  </Stack>
                ) : null}
              </Stack>
            </Box>
          ))}
        </Stack>
      ) : null}

      {persisted || problem.actions?.length || problem.knowledge?.length ? (
        <Stack space="space.150">
          <Heading size="small" as="h2">
            {text('problem.controlledActions')}
          </Heading>
          {problem.actions?.map((action) => (
            <Inline key={action.id} space="space.100" alignBlock="center" shouldWrap>
              <Lozenge appearance={action.riskLevel === 'L4' ? 'removed' : 'inprogress'}>{action.riskLevel}</Lozenge>
              <Text>
                {text('problem.actionItem', {
                  id: action.id,
                  type: text(`problem.actionType.${action.actionType}`),
                  status: text(action.status),
                  target: action.target,
                })}
              </Text>
              {action.resultRef === 'held' || action.resultRef === 'permission_denied' || action.resultRef === 'execution_failed' ? (
                <Text>{text(`problem.result.${action.resultRef}`)}</Text>
              ) : null}
              {persisted && action.status === 'AwaitingApproval' ? (
                <>
                  <Button appearance="primary" onClick={() => run('decideProblemAction', { problemId, actionId: action.id, decision: 'approved' })}>
                    {text('problem.approve')}
                  </Button>
                  <Button appearance="warning" onClick={() => run('decideProblemAction', { problemId, actionId: action.id, decision: 'rejected' })}>
                    {text('problem.reject')}
                  </Button>
                </>
              ) : null}
            </Inline>
          ))}
          {problem.knowledge?.map((item) => (
            <Stack key={item.id} space="space.050">
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Text>{text('problem.knowledgeItem', { id: item.id, title: text(item.title), status: text(item.status) })}</Text>
              {persisted && item.status === 'Pending compilation' ? (
                <Button appearance="default" onClick={() => run('submitProblemKnowledge', { problemId, knowledgeId: item.id })}>
                  {text('problem.submitReview')}
                </Button>
              ) : null}
              {persisted && item.status === 'Pending review' ? (
                <Button
                  appearance="warning"
                  onClick={() =>
                    run('requestProblemAction', {
                      problemId,
                      actionType: 'publish_knowledge',
                      target: item.id,
                      summary: item.title,
                    })
                  }
                >
                  {text('problem.requestPublication')}
                </Button>
              ) : null}
            </Inline>
            {item.body ? <Text size="small">{item.body}</Text> : null}
            </Stack>
          ))}
          {persisted ? (
            <Stack space="space.100">
              <Inline space="space.100" alignBlock="center" shouldWrap>
                {['jsm_note', 'link_bug', 'create_bug', 'confluence_draft', 'change_status', 'customer_reply'].map((kind) => (
                  <Button key={kind} appearance={actionType === kind ? 'primary' : 'subtle'} onClick={() => setActionType(kind)}>
                    {text(`problem.actionType.${kind}`)}
                  </Button>
                ))}
              </Inline>
              {actionType === 'customer_reply' ? <Text size="small">{text('problem.customerReplyNote')}</Text> : null}
              <Inline space="space.100" alignBlock="center" shouldWrap>
                <Textfield
                  value={actionTarget}
                  placeholder={text(`problem.actionTarget.${actionType}`)}
                  onChange={(event) => setActionTarget(event.target.value)}
                />
                <Textfield
                  value={actionSummary}
                  placeholder={text('problem.actionSummary')}
                  onChange={(event) => setActionSummary(event.target.value)}
                />
                <Button
                  appearance="default"
                  onClick={() => {
                    const target = actionTarget.trim();
                    const summary = actionSummary.trim();
                    if (!target || !summary) {
                      setActionError(text('problem.actionRequired'));
                      return;
                    }
                    run('requestProblemAction', { problemId, actionType, target, summary }).then((saved) => {
                      if (!saved) {
                        return;
                      }
                      setActionTarget('');
                      setActionSummary('');
                    });
                  }}
                >
                  {text('problem.requestAction')}
                </Button>
              </Inline>
            </Stack>
          ) : null}
        </Stack>
      ) : null}

      {problem.tasks?.length ? (
        <Stack space="space.150">
          <Heading size="small" as="h2">
            {text('problem.tasks')}
          </Heading>
          <List type="unordered">
            {problem.tasks.map((task) => (
              <ListItem key={task.id}>
                <Text>
                  {task.dependsOnTaskId
                    ? text('problem.taskDepends', { id: task.id, dependsOn: task.dependsOnTaskId, title: text(task.title) })
                    : text('problem.taskReady', { id: task.id, title: text(task.title) })}
                </Text>
              </ListItem>
            ))}
          </List>
        </Stack>
      ) : null}

      <Stack space="space.150">
        <Heading size="small" as="h2">
          {text('problem.actions')}
        </Heading>
        {problem.recommendedActions?.length ? (
          <List type="unordered">
            {problem.recommendedActions.map((action) => (
              <ListItem key={action}>
                <Text weight="semibold">{text(action)}</Text>
              </ListItem>
            ))}
          </List>
        ) : null}
        {persisted ? (
          <Stack space="space.100">
            <Inline space="space.100" alignBlock="center" shouldWrap>
              {['bug', 'incident', 'pull_request', 'commit', 'deployment', 'knowledge'].map((kind) => (
                <Button
                  key={kind}
                  appearance={evidenceKind === kind ? 'primary' : 'subtle'}
                  onClick={() => setEvidenceKind(kind)}
                >
                  {text(`problem.evidenceKind.${kind}`)}
                </Button>
              ))}
            </Inline>
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Textfield
                value={evidenceKey}
                placeholder={text('problem.sourceObject')}
                onChange={(event) => setEvidenceKey(event.target.value)}
              />
              <Textfield
                value={evidenceSummary}
                placeholder={text('problem.evidenceSummary')}
                onChange={(event) => setEvidenceSummary(event.target.value)}
              />
              <Button
                appearance="default"
                onClick={() => {
                  const sourceObjectId = evidenceKey.trim();
                  const summary = evidenceSummary.trim();
                  if (!sourceObjectId || !summary) {
                    setActionError(text('problem.evidenceRequired'));
                    return;
                  }
                  run('recordProblemEvidence', { problemId, evidenceType: evidenceKind, sourceObjectId, summary }).then((saved) => {
                    if (!saved) {
                      return;
                    }
                    setEvidenceKey('');
                    setEvidenceSummary('');
                  });
                }}
              >
                {text('problem.recordEvidence')}
              </Button>
            </Inline>
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Textfield
                value={hypothesisTitle}
                placeholder={text('problem.hypothesisTitle')}
                onChange={(event) => setHypothesisTitle(event.target.value)}
              />
              <Textfield
                value={supportingId}
                placeholder={text('problem.supportingId')}
                onChange={(event) => setSupportingId(event.target.value)}
              />
              <Textfield
                value={contradictingId}
                placeholder={text('problem.contradictingId')}
                onChange={(event) => setContradictingId(event.target.value)}
              />
              <Textfield
                value={impactScope}
                placeholder={text('problem.impactScope')}
                onChange={(event) => setImpactScope(event.target.value)}
              />
              <Textfield
                value={confidence}
                placeholder={text('problem.confidence')}
                onChange={(event) => setConfidence(event.target.value)}
              />
              <Textfield
                value={confidenceBasis}
                placeholder={text('problem.confidenceBasis')}
                onChange={(event) => setConfidenceBasis(event.target.value)}
              />
              <Button
                appearance="default"
                onClick={() => {
                  const title = hypothesisTitle.trim();
                  const supportingEvidenceIds = supportingId.trim() ? [supportingId.trim()] : [];
                  if (!title || supportingEvidenceIds.length === 0) {
                    setActionError(text('problem.hypothesisRequired'));
                    return;
                  }
                  run('proposeProblemHypothesis', {
                    problemId,
                    title,
                    supportingEvidenceIds,
                    contradictingEvidenceIds: contradictingId.trim() ? [contradictingId.trim()] : [],
                    impactScope: impactScope.trim(),
                    confidence: confidence.trim(),
                    confidenceBasis: confidenceBasis.trim(),
                  }).then((saved) => {
                    if (!saved) {
                      return;
                    }
                    setHypothesisTitle('');
                    setSupportingId('');
                    setContradictingId('');
                    setImpactScope('');
                    setConfidence('');
                    setConfidenceBasis('');
                  });
                }}
              >
                {text('problem.proposeHypothesis')}
              </Button>
            </Inline>
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Textfield
                value={solutionSummary}
                placeholder={text('problem.solutionSummary')}
                onChange={(event) => setSolutionSummary(event.target.value)}
              />
              <Textfield
                value={validationCriteria}
                placeholder={text('problem.criteriaPlaceholder')}
                onChange={(event) => setValidationCriteria(event.target.value)}
              />
              <Textfield
                value={solutionRisk}
                placeholder={text('problem.riskPlaceholder')}
                onChange={(event) => setSolutionRisk(event.target.value)}
              />
              <Textfield
                value={solutionExecutor}
                placeholder={text('problem.executorPlaceholder')}
                onChange={(event) => setSolutionExecutor(event.target.value)}
              />
              <Textfield
                value={solutionRollback}
                placeholder={text('problem.rollbackPlaceholder')}
                onChange={(event) => setSolutionRollback(event.target.value)}
              />
              <Button
                appearance="default"
                onClick={() => {
                  const summary = solutionSummary.trim();
                  const criteria = validationCriteria.trim();
                  const risk = solutionRisk.trim();
                  const executor = solutionExecutor.trim();
                  const rollback = solutionRollback.trim();
                  const hypothesisId = problem.hypotheses?.at(-1)?.id;
                  if (!summary || !criteria || !risk || !executor || !rollback || !hypothesisId) {
                    setActionError(text('problem.criteriaRequired'));
                    return;
                  }
                  run('proposeProblemSolution', {
                    problemId,
                    hypothesisId,
                    summary,
                    validationCriteria: criteria,
                    risk,
                    executor,
                    rollback,
                  }).then((saved) => {
                    if (!saved) {
                      return;
                    }
                    setSolutionSummary('');
                    setValidationCriteria('');
                    setSolutionRisk('');
                    setSolutionExecutor('');
                    setSolutionRollback('');
                  });
                }}
              >
                {text('problem.proposeSolution')}
              </Button>
            </Inline>
            {persisted && problem.gaps?.some((gap) => gap.kind === 'human_confirmation' && gap.status === 'Open') ? (
              <Inline space="space.100" alignBlock="center" shouldWrap>
                <Textfield
                  value={confirmer}
                  placeholder={text('problem.confirmer')}
                  onChange={(event) => setConfirmer(event.target.value)}
                />
                <Textfield
                  value={confirmationBasis}
                  placeholder={text('problem.confirmationBasis')}
                  onChange={(event) => setConfirmationBasis(event.target.value)}
                />
                <Button
                  appearance="warning"
                  onClick={() => {
                    const name = confirmer.trim();
                    const basis = confirmationBasis.trim();
                    const hypothesisId = problem.gaps.find(
                      (gap) => gap.kind === 'human_confirmation' && gap.status === 'Open',
                    )?.hypothesisId;
                    if (!name || !basis || !hypothesisId) {
                      setActionError(text('problem.actionRequired'));
                      return;
                    }
                    run('confirmProblemHypothesis', { problemId, hypothesisId, confirmer: name, basis }).then((saved) => {
                      if (!saved) {
                        return;
                      }
                      setConfirmer('');
                      setConfirmationBasis('');
                    });
                  }}
                >
                  {text('problem.confirm')}
                </Button>
              </Inline>
            ) : null}
            {actionError ? (
              <SectionMessage appearance="error" title={text('problem.actionFailed')}>
                <Text>{actionError}</Text>
              </SectionMessage>
            ) : null}
          </Stack>
        ) : null}
        {persisted ? (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Textfield
              value={ticketKey}
              placeholder={text('problem.ticketKey')}
              onChange={(event) => setTicketKey(event.target.value)}
            />
            <Button
              appearance="default"
              onClick={() => {
                const key = ticketKey.trim();
                if (!key) {
                  return;
                }
                invoke('linkProblemTicket', { problemId, ticketKey: key }).then(() => {
                  setTicketKey('');
                  reload();
                });
              }}
            >
              {text('problem.linkTicket')}
            </Button>
          </Inline>
        ) : null}
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Button
            appearance="primary"
            onClick={() =>
              persisted
                ? invoke('recordProblemDiagnostic', { problemId }).then(reload)
                : recordNotice({ id: 'diagnostic', appearance: 'information' })
            }
          >
            {text('problem.diagnosticButton')}
          </Button>
          <Button
            appearance="warning"
            onClick={() =>
              persisted
                ? invoke('recordProblemReview', { problemId }).then(reload)
                : recordNotice({ id: 'review', appearance: 'warning' })
            }
          >
            {text('problem.reviewButton')}
          </Button>
          <Button appearance="subtle" onClick={() => navigate(`/ticket-intelligence/${evidenceTicket}`)}>
            {text('problem.viewEvidence')}
          </Button>
          {problem.customerId ? (
            <Button
              appearance="subtle"
              onClick={() => navigate(`/customer-360/${encodeURIComponent(problem.customerId)}`)}
            >
              {text('problem.openCustomer')}
            </Button>
          ) : null}
          <Button appearance="subtle" onClick={() => navigate('/knowledge-base')}>
            {text('problem.openKnowledge')}
          </Button>
        </Inline>
        {notices.map((notice) => (
          <SectionMessage
            key={notice.id}
            appearance={notice.appearance}
            title={text(notice.id === 'diagnostic' ? 'problem.diagnosticTitle' : 'problem.reviewTitle')}
          >
            <Text>
              {text(notice.id === 'diagnostic' ? 'problem.diagnosticMessage' : 'problem.reviewMessage')}
            </Text>
          </SectionMessage>
        ))}
      </Stack>
    </Stack>
  );
};
