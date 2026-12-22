import React, { useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';
import {
  Box,
  DynamicTable,
  Heading,
  Inline,
  Lozenge,
  Pressable,
  SectionMessage,
  SectionMessageAction,
  Spinner,
  Stack,
  Text,
  xcss,
} from '@forge/react';
import { WORKSPACE_ROWS_PER_PAGE } from '../queue.js';
import { useAppNavigation } from './navigation';
import { useText } from './text';

const PRIORITY_APPEARANCE = {
  Critical: 'danger',
  High: 'warning',
  Medium: 'neutral',
};

const PRIORITY_RANK = {
  Critical: '1',
  High: '2',
  Medium: '3',
};

const LABEL_COLOR = {
  danger: 'color.text.danger',
  warning: 'color.text.warning',
  default: 'color.text.subtlest',
};

const metricColumnStyles = xcss({
  flexGrow: 1,
  minWidth: '140px',
});

const Metric = ({ label, value, tone }) => (
  <Stack space="space.050" alignInline="start">
    <Text
      size="small"
      weight={tone === 'default' ? 'regular' : 'semibold'}
      color={LABEL_COLOR[tone] || LABEL_COLOR.default}
    >
      {label}
    </Text>
    <Heading size="xlarge" as="div">
      {String(value)}
    </Heading>
  </Stack>
);

const buildRows = (tickets, navigate, text) =>
  tickets.map((ticket) => ({
    key: ticket.key,
    cells: [
      {
        key: ticket.key,
        content: (
          <Pressable onClick={() => navigate(`/ticket-intelligence/${ticket.key}`)}>
            <Text weight="semibold" color="color.link">
              {ticket.key}
            </Text>
          </Pressable>
        ),
      },
      { key: ticket.summary, content: text(ticket.summary) },
      {
        key: `${PRIORITY_RANK[ticket.priority] || '9'}-${ticket.key}`,
        content: (
          <Lozenge appearance={PRIORITY_APPEARANCE[ticket.priority] || 'neutral'}>
            {text(ticket.priority)}
          </Lozenge>
        ),
      },
      { key: `${ticket.status}-${ticket.key}`, content: text(ticket.status) },
    ],
  }));

export const ServiceWorkspace = () => {
  const { navigate } = useAppNavigation();
  const { text } = useText();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setError(null);
    setData(null);

    invoke('getServiceWorkspace')
      .then((result) => {
        if (active) {
          setData(result);
        }
      })
      .catch((caught) => {
        if (!active) {
          return;
        }
        setError(caught instanceof Error ? caught.message : text('workspace.couldNotLoad'));
      });

    return () => {
      active = false;
    };
  }, [reloadKey]);

  if (error) {
    return (
      <SectionMessage
        appearance="error"
        title={text('workspace.unavailable')}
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
    return <Spinner size="large" label={text('workspace.loading')} />;
  }

  const blocked = data.source?.kind === 'unavailable' ? data.source.reason : null;
  if (blocked) {
    return (
      <Stack space="space.300">
        <Heading size="large" as="h1">
          {text('page.title')}
        </Heading>
        <SectionMessage
          appearance="warning"
          title={text('workspace.blockedTitle')}
          actions={
            blocked === 'projects_not_configured' ? (
              <SectionMessageAction onClick={() => navigate('/admin')}>
                {text('workspace.openAdmin')}
              </SectionMessageAction>
            ) : undefined
          }
        >
          <Text>{text(`workspace.blocked.${blocked}`)}</Text>
        </SectionMessage>
      </Stack>
    );
  }

  const metrics = Array.isArray(data.metrics) ? data.metrics : [];
  const tickets = Array.isArray(data.tickets) ? data.tickets : [];
  const insight = data.insight;

  return (
    <Stack space="space.300">
      <Inline spread="space-between" alignBlock="center">
        <Heading size="large" as="h1">
          {text('page.title')}
        </Heading>
        <Lozenge appearance="success">{text('nav.serviceWorkspace')}</Lozenge>
      </Inline>

      <Inline shouldWrap space="space.200" alignBlock="start">
        {metrics.map((metric) => (
          <Box key={metric.key} xcss={metricColumnStyles}>
            <Metric label={text(metric.label)} value={metric.value} tone={metric.tone} />
          </Box>
        ))}
      </Inline>

      <Stack space="space.150">
        <Heading size="medium" as="h2">
          {text('workspace.overview')}
        </Heading>
        <DynamicTable
          label={text('workspace.overview')}
          head={{
            cells: [
              { key: 'key', content: text('workspace.ticket'), isSortable: true },
              { key: 'summary', content: text('workspace.customerIssue'), isSortable: true },
              { key: 'priority', content: text('workspace.priority'), isSortable: true },
              { key: 'status', content: text('workspace.status'), isSortable: true },
            ],
          }}
          rows={buildRows(tickets, navigate, text)}
          rowsPerPage={WORKSPACE_ROWS_PER_PAGE}
          emptyView={<Text>{text('workspace.empty')}</Text>}
        />
      </Stack>

      {insight ? (
        <Stack space="space.150">
          <Heading size="medium" as="h2">
            {text('workspace.alert')}
          </Heading>
          <SectionMessage
            appearance="warning"
            title={text(insight.title)}
            actions={
              insight.ticketKey ? (
                <SectionMessageAction onClick={() => navigate(`/ticket-intelligence/${insight.ticketKey}`)}>
                  {text('workspace.suggestion', { suggestion: text(insight.suggestion) })}
                </SectionMessageAction>
              ) : undefined
            }
          >
            <Text>{text(insight.summary)}</Text>
          </SectionMessage>
        </Stack>
      ) : null}
    </Stack>
  );
};
