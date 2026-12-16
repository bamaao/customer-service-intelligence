import React, { useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';
import {
  Box,
  Button,
  Heading,
  Inline,
  List,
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
                {hypothesis.likelihood ? (
                  <Lozenge appearance="warning">{text(hypothesis.likelihood)}</Lozenge>
                ) : null}
              </Inline>
              <EvidenceLine label="problem.supporting" value={hypothesis.supporting} />
              {hypothesis.contradicting ? (
                <EvidenceLine label="problem.contradicting" value={hypothesis.contradicting} />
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

  if (!data.found) {
    return (
      <SectionMessage
        appearance="warning"
        title={text('problem.notFound')}
        actions={
          <SectionMessageAction onClick={() => navigate('/problem-resolution/PRB-00128')}>
            {text('common.viewRecord', { id: 'PRB-00128' })}
          </SectionMessageAction>
        }
      >
        <Text>{text('common.notFound', { id: data.problemId || problemId })}</Text>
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
        <SectionMessage
          appearance="information"
          title={text('problem.notStarted')}
          actions={
            <SectionMessageAction onClick={() => navigate('/problem-resolution/PRB-00128')}>
              {text('common.viewRecord', { id: 'PRB-00128' })}
            </SectionMessageAction>
          }
        >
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
          <Lozenge appearance="information">{text(problem.status)}</Lozenge>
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

      <Stack space="space.150">
        <Heading size="small" as="h2">
          {text('problem.hypotheses')}
        </Heading>
        <HypothesisCard hypotheses={problem.hypotheses} />
      </Stack>

      <Stack space="space.150">
        <Heading size="small" as="h2">
          {text('problem.actions')}
        </Heading>
        <List type="unordered">
          {problem.recommendedActions.map((action) => (
            <ListItem key={action}>
              <Text weight="semibold">{text(action)}</Text>
            </ListItem>
          ))}
        </List>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Button
            appearance="primary"
            onClick={() =>
              recordNotice({
                id: 'diagnostic',
                appearance: 'information',
              })
            }
          >
            {text('problem.diagnosticButton')}
          </Button>
          <Button
            appearance="warning"
            onClick={() =>
              recordNotice({
                id: 'review',
                appearance: 'warning',
              })
            }
          >
            {text('problem.reviewButton')}
          </Button>
          <Button appearance="subtle" onClick={() => navigate(`/ticket-intelligence/${evidenceTicket}`)}>
            {text('problem.viewEvidence')}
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
