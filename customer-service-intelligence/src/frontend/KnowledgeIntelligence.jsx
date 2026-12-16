import React, { useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';
import {
  Box,
  Button,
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
  Textfield,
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

const shownReason = (text, reason) => {
  const key = `knowledge.reason.${reason}`;
  const translated = text(key);
  return translated === key ? reason : translated;
};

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
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState([]);
  const [searchNote, setSearchNote] = useState('');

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

  const search = () => {
    invoke('searchWiki', { query })
      .then((result) => {
        setHits(result?.hits || []);
        setSearchNote(result?.compiled ? '' : result?.source?.reason || 'no_corpus');
      })
      .catch((caught) => {
        setHits([]);
        setSearchNote(caught instanceof Error ? caught.message : text('knowledge.couldNotLoad'));
      });
  };

  return (
    <Stack space="space.300">
      <Inline spread="space-between" alignBlock="center">
        <Heading size="medium" as="h1">
          {text('nav.knowledgeIntelligence')}
        </Heading>
        <Lozenge appearance={data.compiled ? 'inprogress' : 'default'}>
          {text(data.compiled ? 'knowledge.compiled' : 'knowledge.notCompiled')}
        </Lozenge>
      </Inline>
      <Text>{text(data.compiled ? 'knowledge.indexLive' : 'knowledge.notCompiledBody')}</Text>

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
                <Text>{text(step.detail, { count: step.count ?? 0 })}</Text>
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

      <Stack space="space.150">
        <Heading size="small" as="h2">
          {text('knowledge.searchTitle')}
        </Heading>
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Textfield
            value={query}
            placeholder={text('knowledge.query')}
            onChange={(event) => setQuery(event.target.value)}
          />
          <Button appearance="primary" onClick={search}>
            {text('knowledge.search')}
          </Button>
        </Inline>
        {searchNote ? <Text>{shownReason(text, searchNote)}</Text> : null}
        {hits.length ? (
          <List type="unordered">
            {hits.map((hit) => (
              <ListItem key={hit.pageId}>
                <Text>{`${hit.title} — ${hit.summary}`}</Text>
              </ListItem>
            ))}
          </List>
        ) : null}
      </Stack>
    </Stack>
  );
};
