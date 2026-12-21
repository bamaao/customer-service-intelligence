import React, { useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';
import {
  Box,
  Heading,
  Lozenge,
  SectionMessage,
  SectionMessageAction,
  Spinner,
  Stack,
  Text,
  xcss,
} from '@forge/react';
import { useText } from './text';

const metricColumnStyles = xcss({
  flexGrow: 1,
  minWidth: '140px',
});

export const ManagementReport = () => {
  const { text } = useText();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setError(null);
    setData(null);
    invoke('getManagementReport')
      .then((result) => {
        if (active) {
          setData(result);
        }
      })
      .catch((caught) => {
        if (!active) {
          return;
        }
        setError(caught instanceof Error ? caught.message : text('report.couldNotLoad'));
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  if (error) {
    return (
      <SectionMessage
        appearance="error"
        title={text('report.unavailable')}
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
    return <Spinner size="large" label={text('report.loading')} />;
  }

  if (data.source?.kind === 'unavailable') {
    return (
      <Stack space="space.300">
        <Heading size="medium" as="h1">
          {text('nav.analytics')}
        </Heading>
        <SectionMessage appearance="warning" title={text('workspace.blockedTitle')}>
          <Text>{text(`workspace.blocked.${data.source.reason}`)}</Text>
        </SectionMessage>
      </Stack>
    );
  }

  const explain = (item) =>
    text(
      item.basis,
      item.count == null && item.confirmed == null ? undefined : { count: item.count ?? 0, confirmed: item.confirmed ?? 0 },
    );

  return (
    <Stack space="space.300">
      <Heading size="medium" as="h1">
        {text('nav.analytics')}
      </Heading>
      <Stack space="space.100">
        {data.metrics.map((metric) => (
          <Box key={metric.key} xcss={metricColumnStyles}>
            <Text size="small" color="color.text.subtlest">
              {text(metric.label)}
            </Text>
            <Heading size="large" as="div">
              {String(metric.value)}
            </Heading>
          </Box>
        ))}
      </Stack>
      <Stack space="space.100">
        <Heading size="small" as="h2">
          {text('report.findings')}
        </Heading>
        {data.findings.map((finding) => (
          <Stack key={finding.basis} space="space.050">
            <Lozenge appearance={finding.tone || 'warning'}>{text(finding.label)}</Lozenge>
            <Text>{explain(finding)}</Text>
          </Stack>
        ))}
      </Stack>
      {data.trends?.length ? (
        <Stack space="space.100">
          <Heading size="small" as="h2">
            {text('customer.trends')}
          </Heading>
          {data.trends.map((item) => (
            <Stack key={item.key} space="space.050">
              <Text>{`${text(item.label)}: ${item.count}`}</Text>
              <Text size="small" color="color.text.subtle">
                {text(item.basis)}
              </Text>
            </Stack>
          ))}
        </Stack>
      ) : null}
      <CountList title={text('report.problems')} rows={data.problemStatuses} empty={text('report.empty')} text={text} />
      <CountList title={text('report.knowledge')} rows={data.knowledgeStatuses} empty={text('report.empty')} text={text} />
    </Stack>
  );
};

const CountList = ({ title, rows, empty, text }) => (
  <Stack space="space.100">
    <Heading size="small" as="h2">
      {title}
    </Heading>
    {rows?.length ? (
      rows.map((row) => (
        <Text key={row.status}>
          {text(row.status)}: {row.count}
        </Text>
      ))
    ) : (
      <Text>{empty}</Text>
    )}
  </Stack>
);
