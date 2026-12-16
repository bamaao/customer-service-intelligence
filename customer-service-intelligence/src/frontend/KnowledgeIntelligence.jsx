import React, { useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';
import {
  Box,
  DynamicTable,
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

const STATUS_APPEARANCE = {
  warning: 'warning',
  success: 'success',
  neutral: 'neutral',
  information: 'information',
};

const metricColumnStyles = xcss({
  flexGrow: 1,
  minWidth: '120px',
});

const formatCount = (value) => Number(value).toLocaleString('en-US');

const sourcePath = (update) => {
  if (update.sourceKind === 'problem') {
    return `/problem-resolution/${update.source}`;
  }
  if (update.sourceKind === 'ticket') {
    return `/ticket-intelligence/${update.source}`;
  }
  return null;
};

const Metric = ({ label, value }) => (
  <Stack space="space.050" alignInline="start">
    <Text size="small" color="color.text.subtlest">
      {label}
    </Text>
    <Heading size="xlarge" as="div">
      {formatCount(value)}
    </Heading>
  </Stack>
);

const SourceCell = ({ update, navigate }) => {
  const path = sourcePath(update);
  if (!path) {
    return <Text>{update.source}</Text>;
  }
  return (
    <Pressable onClick={() => navigate(path)}>
      <Text color="color.link">{update.source}</Text>
    </Pressable>
  );
};

const buildRows = (updates, navigate, text) =>
  updates.map((update) => ({
    key: update.title,
    cells: [
      { key: update.title, content: text(update.title) },
      {
        key: update.source,
        content: <SourceCell update={update} navigate={navigate} />,
      },
      {
        key: `${update.status}-${update.title}`,
        content: (
          <Lozenge appearance={STATUS_APPEARANCE[update.tone] || 'neutral'}>
            {text(update.status)}
          </Lozenge>
        ),
      },
    ],
  }));

export const KnowledgeIntelligence = () => {
  const { navigate } = useAppNavigation();
  const { text } = useText();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setError(null);
    setData(null);

    invoke('getKnowledgeIntelligence')
      .then((result) => {
        if (active) {
          setData(result);
        }
      })
      .catch((caught) => {
        if (!active) {
          return;
        }
        setError(caught instanceof Error ? caught.message : text('knowledge.couldNotLoad'));
      });

    return () => {
      active = false;
    };
  }, [reloadKey]);

  if (error) {
    return (
      <SectionMessage
        appearance="error"
        title={text('knowledge.unavailable')}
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
    return <Spinner size="large" label={text('knowledge.loading')} />;
  }

  return (
    <Stack space="space.300">
      <Inline spread="space-between" alignBlock="center">
        <Heading size="medium" as="h1">
          {text('nav.knowledgeIntelligence')}
        </Heading>
        <Lozenge appearance="success">Hybrid Wiki-RAG</Lozenge>
      </Inline>

      <Inline shouldWrap space="space.200" alignBlock="start">
        {data.metrics.map((metric) => (
          <Box key={metric.key} xcss={metricColumnStyles}>
            <Metric label={text(metric.label)} value={metric.value} />
          </Box>
        ))}
      </Inline>

      <Stack space="space.150">
        <Heading size="small" as="h2">
          {text('knowledge.pipeline')}
        </Heading>
        <List type="ordered">
          {data.pipeline.map((step) => (
            <ListItem key={step.name}>
              <Inline space="space.050" alignBlock="baseline" shouldWrap>
                <Text weight="semibold">{`${text(step.name)} —`}</Text>
                <Text>{text(step.detail)}</Text>
              </Inline>
            </ListItem>
          ))}
        </List>
      </Stack>

      <Stack space="space.150">
        <Heading size="small" as="h2">
          {text('knowledge.updates')}
        </Heading>
        <DynamicTable
          label={text('knowledge.updates')}
          head={{
            cells: [
              { key: 'title', content: text('knowledge.entry') },
              { key: 'source', content: text('knowledge.source') },
              { key: 'status', content: text('knowledge.status') },
            ],
          }}
          rows={buildRows(data.updates, navigate, text)}
          emptyView={<Text>{text('knowledge.empty')}</Text>}
        />
      </Stack>
    </Stack>
  );
};
