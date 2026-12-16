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
  SectionMessage,
  SectionMessageAction,
  Spinner,
  Stack,
  Text,
  xcss,
} from '@forge/react';
import { useAppNavigation } from './navigation';
import { ticketSections } from '../ticketView.js';
import { useText } from './text';

const PRIORITY_APPEARANCE = {
  Highest: 'danger',
  Critical: 'danger',
  High: 'warning',
  Medium: 'neutral',
};

const ACTIONS = [
  { labelKey: 'ticket.viewRelated', appearance: 'default', path: '/incident-intelligence' },
  { labelKey: 'ticket.startAnalysis', appearance: 'primary', path: '/problem-resolution/PRB-00128' },
  { labelKey: 'ticket.recommendSolution', appearance: 'subtle', path: '/knowledge-base' },
];

const headerStyles = xcss({
  borderBottomColor: 'color.border',
  borderBottomStyle: 'solid',
  borderBottomWidth: 'border.width',
});

const conclusionStyles = xcss({
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'radius.medium',
});

const formatContext = (context, text) =>
  context.map((item) => `${text(item.label)}${text('common.labelSuffix')}${text(item.value)}`).join(' · ');

const TicketHeader = ({ ticket }) => {
  const { text } = useText();
  return (
    <Box xcss={headerStyles} paddingBlockEnd="space.200">
      <Stack space="space.100">
        <Inline spread="space-between" alignBlock="center">
          <Heading size="medium" as="h1">
            {`${ticket.key} · ${text(ticket.summary)}`}
          </Heading>
          {ticket.priority ? (
            <Lozenge appearance={PRIORITY_APPEARANCE[ticket.priority] || 'neutral'}>
              {text(ticket.priority)}
            </Lozenge>
          ) : null}
        </Inline>
        {ticket.context?.length ? (
          <Text color="color.text.subtle">{formatContext(ticket.context, text)}</Text>
        ) : null}
      </Stack>
    </Box>
  );
};

const UnderstandingList = ({ items }) => {
  const { text } = useText();
  return (
    <List type="unordered">
      {items.map((item) => (
        <ListItem key={item.label}>
          <Inline space="space.0" alignBlock="baseline">
            <Text weight="semibold">{`${text(item.label)}${text('common.labelSuffix')}`}</Text>
            <Text>{text(item.value)}</Text>
            {item.basis ? (
              <Text size="small" color="color.text.subtlest">{text(item.basis)}</Text>
            ) : null}
          </Inline>
        </ListItem>
      ))}
    </List>
  );
};

const EvidenceList = ({ items }) => {
  const { text } = useText();
  return (
    <List type="ordered">
      {items.map((item) => (
        <ListItem key={item.title}>
          <Stack space="space.050">
            <Text weight="semibold">{text(item.title)}</Text>
            <Text size="small" color="color.text.subtle">
              {text(item.detail)}
            </Text>
            {item.locator ? (
              <Text size="small" color="color.text.subtlest">{item.locator}</Text>
            ) : null}
          </Stack>
        </ListItem>
      ))}
    </List>
  );
};

export const TicketIntelligence = ({ ticketKey }) => {
  const { navigate } = useAppNavigation();
  const { text } = useText();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setError(null);
    setData(null);

    invoke('getTicketIntelligence', { ticketKey })
      .then((result) => {
        if (active) {
          setData(result);
        }
      })
      .catch((caught) => {
        if (!active) {
          return;
        }
        setError(caught instanceof Error ? caught.message : text('ticket.couldNotLoad'));
      });

    return () => {
      active = false;
    };
  }, [ticketKey, reloadKey]);

  if (error) {
    return (
      <SectionMessage
        appearance="error"
        title={text('ticket.unavailable')}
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
    return <Spinner size="large" label={text('ticket.loading')} />;
  }

  const sampleNotice = data.source?.kind === 'sample' ? data.source.reason : null;
  const sampleBanner = sampleNotice ? (
    <SectionMessage appearance="information" title={text('ticket.sampleTitle')}>
      <Text>{text(`ticket.sample.${sampleNotice}`)}</Text>
    </SectionMessage>
  ) : null;

  if (!data.found) {
    const denied = data.reason === 'permission_denied';
    return (
      <Stack space="space.200">
        {sampleBanner}
        <SectionMessage
          appearance={denied ? 'error' : 'warning'}
          title={text(denied ? 'ticket.permissionDenied' : 'ticket.notFound')}
          actions={
            <SectionMessageAction onClick={() => navigate('/service-workspace')}>
              {text('common.backToWorkspace')}
            </SectionMessageAction>
          }
        >
          <Text>
            {denied
              ? text('ticket.permissionDeniedBody')
              : text('common.notFound', { id: data.ticketKey || ticketKey })}
          </Text>
        </SectionMessage>
      </Stack>
    );
  }

  const ticket = data.ticket;
  const sections = ticketSections(ticket);
  const hasBody =
    sections.description || sections.understanding || sections.evidence || sections.conclusion;

  if (!hasBody) {
    return (
      <Stack space="space.300">
        {sampleBanner}
        <TicketHeader ticket={ticket} />
        <SectionMessage appearance="information" title={text('ticket.noUnderstanding')}>
          <Text>{text('ticket.noUnderstandingBody')}</Text>
        </SectionMessage>
      </Stack>
    );
  }

  return (
    <Stack space="space.300">
      {sampleBanner}
      <TicketHeader ticket={ticket} />
      {data.source?.kind === 'jsm' ? (
        <Button
          appearance="primary"
          onClick={() => {
            invoke('openProblem', {
              problemId: `PRB-${ticket.key}`,
              ticketKey: ticket.key,
              summary: ticket.summary,
            }).then((result) => {
              if (result?.found && result.source?.kind === 'sql') {
                navigate(`/problem-resolution/PRB-${ticket.key}`);
              }
            });
          }}
        >
          {text('ticket.startAnalysis')}
        </Button>
      ) : null}

      {sections.description ? (
        <Stack space="space.100">
          <Heading size="small" as="h2">
            {text('ticket.description')}
          </Heading>
          <Text>{text(ticket.description)}</Text>
        </Stack>
      ) : null}

      {sections.understanding ? (
        <Stack space="space.100">
          <Heading size="small" as="h2">
            {text('ticket.understanding')}
          </Heading>
          <UnderstandingList items={ticket.understanding} />
        </Stack>
      ) : null}

      {sections.evidence ? (
        <Stack space="space.100">
          <Heading size="small" as="h2">
            {text('ticket.evidence')}
          </Heading>
          <EvidenceList items={ticket.evidence} />
        </Stack>
      ) : null}

      {sections.conclusion ? (
        <Stack space="space.100">
          <Heading size="small" as="h2">
            {text('ticket.conclusion')}
          </Heading>
          <Box padding="space.200" xcss={conclusionStyles}>
            <Stack space="space.150">
              <Lozenge appearance="warning">{text(ticket.conclusion.status)}</Lozenge>
              <Text>{text(ticket.conclusion.text)}</Text>
              <Inline space="space.100" alignBlock="center" shouldWrap>
                {ACTIONS.map((action) => (
                  <Button
                    key={action.labelKey}
                    appearance={action.appearance}
                    onClick={() => navigate(action.path)}
                  >
                    {text(action.labelKey)}
                  </Button>
                ))}
              </Inline>
            </Stack>
          </Box>
        </Stack>
      ) : null}
    </Stack>
  );
};
