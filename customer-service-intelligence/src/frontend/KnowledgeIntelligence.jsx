import React, { useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';
import {
  Box,
  Button,
  DynamicTable,
  FilePicker,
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
  TextArea,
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

const COMPILER_TEXT = {
  'llama-3.3-70b': 'knowledge.compiler.llama',
  not_configured: 'knowledge.compiler.not_configured',
  model: 'knowledge.compiler.model',
};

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
    key: update.pageId || update.title,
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
  const [answer, setAnswer] = useState(null);
  const [searchNote, setSearchNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadBody, setUploadBody] = useState('');
  const [uploadKind, setUploadKind] = useState('upload');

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

  const run = (work) => {
    setBusy(true);
    setActionError('');
    work()
      .then((result) => {
        setData(result);
      })
      .catch((caught) => {
        setActionError(caught instanceof Error ? caught.message : text('knowledge.couldNotLoad'));
      })
      .finally(() => setBusy(false));
  };

  const search = () => {
    invoke('searchWiki', { query })
      .then((result) => {
        setHits(result?.hits || []);
        setAnswer(result?.answer || null);
        setSearchNote(result?.compiled ? '' : result?.source?.reason || 'no_corpus');
      })
      .catch((caught) => {
        setHits([]);
        setAnswer(null);
        setSearchNote(caught instanceof Error ? caught.message : text('knowledge.couldNotLoad'));
      });
  };

  const bodyKey =
    !data.compiled && data.source?.reason === 'no_corpus'
      ? 'knowledge.noCorpusBody'
      : data.compiled
        ? data.engine?.denseEmbedder
          ? 'knowledge.indexLiveDense'
          : 'knowledge.indexLive'
        : 'knowledge.notCompiledBody';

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
      <Text>{text(bodyKey)}</Text>
      {data.compiledAt ? (
        <Text>{text('knowledge.compiledAt', { at: data.compiledAt, trigger: text(`knowledge.trigger.${data.trigger}`) })}</Text>
      ) : null}
      {data.engine?.bitbucket ? <Text>{text(`knowledge.bitbucket.${data.engine.bitbucket}`)}</Text> : null}
      {data.engine?.vector ? <Text>{text(`knowledge.vector.${data.engine.vector}`)}</Text> : null}
      {data.engine?.lexical ? <Text>{text(`knowledge.lexical.${data.engine.lexical}`)}</Text> : null}
      {data.engine?.compiler ? <Text>{text(COMPILER_TEXT[data.engine.compiler] || 'knowledge.compiler.model')}</Text> : null}
      {data.compiled && data.engine?.lint ? (
        <Text>
          {text('knowledge.lint', {
            broken: data.engine.lint.broken ?? 0,
            orphans: data.engine.lint.orphans ?? 0,
            dangling: data.engine.lint.dangling ?? 0,
            findings: data.engine.lint.findings?.length ?? 0,
          })}
        </Text>
      ) : null}
      {data.engine?.lint?.findings?.length ? (
        <List type="unordered">
          {data.engine.lint.findings.map((finding) => (
            <ListItem key={`${finding.kind}:${(finding.pageIds || []).join(',')}`}>
              <Text>{`${text(`knowledge.finding.${finding.kind}`)} ${finding.note}`}</Text>
            </ListItem>
          ))}
        </List>
      ) : null}
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Button appearance="primary" disabled={busy} onClick={() => run(() => invoke('compileKnowledge'))}>
          {text('knowledge.compile')}
        </Button>
      </Inline>
      {actionError ? <Text>{actionError}</Text> : null}
      <Stack space="space.100">
        <Heading size="small" as="h2">
          {text('knowledge.uploadTitle')}
        </Heading>
        <FilePicker
          label={text('knowledge.uploadFile')}
          description={text('knowledge.uploadFileDescription')}
          onChange={(files) => {
            const file = (files || []).find((item) => item?.data && item?.name);
            if (!file) {
              return undefined;
            }
            return run(() => invoke('submitKnowledgeSource', { file, kind: uploadKind }));
          }}
        />
        <Inline space="space.100" alignBlock="center" shouldWrap>
          {['upload', 'monitor', 'log', 'external'].map((kind) => (
            <Button key={kind} appearance={uploadKind === kind ? 'primary' : 'subtle'} onClick={() => setUploadKind(kind)}>
              {text(`knowledge.kind.${kind}`)}
            </Button>
          ))}
        </Inline>
        <Textfield
          value={uploadTitle}
          placeholder={text('knowledge.uploadName')}
          onChange={(event) => setUploadTitle(typeof event === 'string' ? event : event.target.value)}
        />
        <TextArea
          name="knowledge-upload"
          label={text('knowledge.uploadBody')}
          value={uploadBody}
          onChange={(event) => setUploadBody(typeof event === 'string' ? event : event.target.value)}
        />
        <Button
          disabled={busy}
          onClick={() =>
            run(() =>
              invoke('submitKnowledgeSource', { title: uploadTitle, text: uploadBody, kind: uploadKind }).then((result) => {
                setUploadTitle('');
                setUploadBody('');
                return result;
              }),
            )
          }
        >
          {text('knowledge.uploadSubmit')}
        </Button>
      </Stack>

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
        {answer?.text ? (
          <Stack space="space.100">
            <Text>{text('knowledge.answerUnconfirmed')}</Text>
            <Text>{answer.text}</Text>
            <Button
              disabled={busy}
              onClick={() =>
                run(() => invoke('writeBackKnowledge', { text: answer.text }))
              }
            >
              {text('knowledge.writeBack')}
            </Button>
          </Stack>
        ) : null}
        {data.writeBackAccepted ? <Text>{text('knowledge.writeBackAccepted')}</Text> : null}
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
