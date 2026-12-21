import React, { useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';
import {
  Box,
  Button,
  CodeBlock,
  FilePicker,
  Heading,
  Inline,
  Label,
  List,
  ListItem,
  Lozenge,
  Pressable,
  SectionMessage,
  SectionMessageAction,
  Select,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  TextArea,
  Textfield,
  xcss,
} from '@forge/react';
import { useText } from './text';
import { invokePayloadFits } from '../uploadBudget.js';

const libraryRowStyles = xcss({
  width: '100%',
});

const libraryNavStyles = xcss({
  width: '42%',
  minWidth: '0px',
  maxWidth: '42%',
  maxHeight: '720px',
  overflow: 'auto',
});

const libraryBodyStyles = xcss({
  width: '56%',
  minWidth: '0px',
  maxWidth: '56%',
  maxHeight: '720px',
  overflow: 'auto',
});

const libraryItemStyles = xcss({
  padding: 'space.100',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'radius.medium',
  backgroundColor: 'elevation.surface',
});

const libraryItemSelectedStyles = xcss({
  padding: 'space.100',
  borderColor: 'color.border.selected',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'radius.medium',
  backgroundColor: 'color.background.selected',
});

const libraryOpenStyles = xcss({
  width: '100%',
  textAlign: 'start',
  backgroundColor: 'elevation.surface',
});

const libraryOpenSelectedStyles = xcss({
  width: '100%',
  textAlign: 'start',
  backgroundColor: 'color.background.selected',
});

const FOLDER_ORDER = ['', 'raw', 'wiki', 'wiki/sources', 'wiki/concepts', 'wiki/entities', 'wiki/claims', 'wiki/syntheses', 'wiki/archive'];

const groupLibraryFiles = (files) => {
  const byFolder = new Map();
  for (const file of files || []) {
    const folder = file.folder || '';
    if (!byFolder.has(folder)) {
      byFolder.set(folder, []);
    }
    byFolder.get(folder).push(file);
  }
  return [...byFolder.keys()]
    .sort((left, right) => {
      const leftIndex = FOLDER_ORDER.indexOf(left);
      const rightIndex = FOLDER_ORDER.indexOf(right);
      return (leftIndex === -1 ? 99 : leftIndex) - (rightIndex === -1 ? 99 : rightIndex) || left.localeCompare(right);
    })
    .map((folder) => ({ folder, files: byFolder.get(folder) }));
};

const LINT_HOURS = Array.from({ length: 24 }, (_, hour) => {
  const label = `${String(hour).padStart(2, '0')}:00`;
  return { label, value: String(hour) };
});

const UPLOAD_REJECTION = {
  pdf_unreadable: 'knowledge.pdfUnreadable',
  payload_too_large: 'knowledge.payloadTooLarge',
  object_too_large: 'knowledge.objectTooLarge',
  empty: 'knowledge.addSourceEmpty',
};

const shownReason = (text, reason) => {
  const key = `knowledge.reason.${reason}`;
  const translated = text(key);
  return translated === key ? reason : translated;
};

export const KnowledgeIntelligence = () => {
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
  const [entryMode, setEntryMode] = useState('confluence');
  const [tab, setTab] = useState(0);
  const [confluenceQuery, setConfluenceQuery] = useState('');
  const [confluenceCandidates, setConfluenceCandidates] = useState([]);
  const [confluenceList, setConfluenceList] = useState({ start: 0, limit: 25, total: 0, hasMore: false });
  const [confluenceSearched, setConfluenceSearched] = useState(false);
  const [fetchingPageId, setFetchingPageId] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploadRejected, setUploadRejected] = useState('');
  const [selectedPath, setSelectedPath] = useState('');
  const [fileBody, setFileBody] = useState('');
  const [fileNote, setFileNote] = useState('');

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

  useEffect(() => {
    if (!data?.ingestPending || data.ingestQueued === false) {
      return undefined;
    }
    let active = true;
    const timer = setInterval(() => {
      invoke('getKnowledgeIntelligence')
        .then((result) => {
          if (active && result) {
            setData(result);
          }
        })
        .catch(() => {});
    }, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [data?.ingestPending, data?.ingestQueued]);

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
        setUploadRejected(result?.uploadRejected || '');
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

  const openLibraryFile = (path) => {
    setSelectedPath(path);
    setFileNote('');
    invoke('readKnowledgeFile', { path })
      .then((result) => {
        if (result?.found) {
          setFileBody(result.body || '');
          return;
        }
        setFileBody('');
        setFileNote(text('knowledge.libraryMissing'));
      })
      .catch((caught) => {
        setFileBody('');
        setFileNote(caught instanceof Error ? caught.message : text('knowledge.couldNotLoad'));
      });
  };

  const bodyKey =
    tab === 0
      ? 'knowledge.ingestBody'
      : tab === 1
        ? data.libraryFiles?.length
          ? 'knowledge.libraryBody'
          : 'knowledge.libraryEmpty'
        : !data.compiled && data.source?.reason === 'no_corpus'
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
      {tab !== 0 && tab !== 1 && data.compiledAt ? (
        <Text>{text('knowledge.compiledAt', { at: data.compiledAt, trigger: text(`knowledge.trigger.${data.trigger}`) })}</Text>
      ) : null}
      {tab === 1 && data.compiledAt ? (
        <Text>{text('knowledge.compiledAt', { at: data.compiledAt, trigger: text(`knowledge.trigger.${data.trigger}`) })}</Text>
      ) : null}
      {actionError ? <Text>{actionError}</Text> : null}
      {data.deleteRejected ? <Text>{text(`knowledge.deleteRejected.${data.deleteRejected}`)}</Text> : null}
      <Tabs
        id="knowledge-sections"
        selected={tab}
        onChange={(index) => {
          if (typeof index === 'number') {
            setTab(index);
          }
        }}
      >
        <TabList>
          <Tab>{text('knowledge.tab.sources')}</Tab>
          <Tab>{text('knowledge.tab.library')}</Tab>
          <Tab>{text('knowledge.tab.search')}</Tab>
          <Tab>{text('knowledge.tab.lint')}</Tab>
        </TabList>
        <TabPanel>
      <Stack space="space.200">
        <Stack space="space.100">
          <Heading size="small" as="h2">
            {text('knowledge.uploadTitle')}
          </Heading>
          <Text>{text('knowledge.entryHint')}</Text>
          {uploadRejected ? (
            <SectionMessage appearance="warning" title={text('knowledge.uploadRejectedTitle')}>
              <Text>{text(UPLOAD_REJECTION[uploadRejected] || 'knowledge.pdfUnreadable')}</Text>
            </SectionMessage>
          ) : null}
          <Inline space="space.100" alignBlock="center" shouldWrap>
            {['confluence', 'upload', 'text'].map((mode) => (
              <Button key={mode} appearance={entryMode === mode ? 'primary' : 'subtle'} onClick={() => setEntryMode(mode)}>
                {text(`knowledge.entry.${mode}`)}
              </Button>
            ))}
          </Inline>
        </Stack>
        {entryMode === 'confluence' ? (
          <Stack space="space.100">
            <Text>{text('knowledge.confluenceHint')}</Text>
            {data.confluenceRejected ? (
              <SectionMessage appearance="warning" title={text('knowledge.confluenceRejectedTitle')}>
                <Text>{text(`knowledge.confluenceRejected.${data.confluenceRejected}`)}</Text>
              </SectionMessage>
            ) : null}
            <Textfield
              name="knowledge-confluence-query"
              label={text('knowledge.confluenceQuery')}
              value={confluenceQuery}
              onChange={(event) => setConfluenceQuery(typeof event === 'string' ? event : event.target.value)}
            />
            <Button
              appearance="default"
              disabled={busy}
              onClick={() =>
                run(() =>
                  invoke('previewConfluence', { query: confluenceQuery, start: 0 }).then((result) => {
                    setConfluenceSearched(true);
                    setConfluenceCandidates(result?.confluenceCandidates || []);
                    setConfluenceList(result?.confluenceList || { start: 0, limit: 25, total: 0, hasMore: false });
                    return result;
                  }),
                )
              }
            >
              {text('knowledge.confluenceSearch')}
            </Button>
            {confluenceSearched && confluenceCandidates.length ? (
              <Text>
                {text('knowledge.confluenceRange', {
                  from: confluenceList.start + 1,
                  to: confluenceList.start + confluenceCandidates.length,
                  total: confluenceList.total ?? confluenceList.start + confluenceCandidates.length,
                })}
              </Text>
            ) : null}
            {confluenceCandidates.length ? (
              <List type="unordered">
                {confluenceCandidates.map((page) => {
                  const fetchedThisPage = data.confluenceFetched === `confluence-${page.id}`;
                  const alreadyInLibrary = fetchedThisPage && data.confluenceAlreadyInLibrary;
                  const queuedThisPage = fetchedThisPage && data.ingestQueued;
                  const savedThisPage = fetchedThisPage && !data.confluenceAlreadyInLibrary && !queuedThisPage;
                  return (
                  <ListItem key={page.id}>
                    <Stack space="space.050">
                      <Text weight="semibold">{page.title}</Text>
                      {page.excerpt ? <Text>{String(page.excerpt).slice(0, 120)}</Text> : null}
                      <Button
                        appearance="subtle"
                        disabled={busy || fetchingPageId === page.id}
                        onClick={() => {
                          setFetchingPageId(page.id);
                          run(() =>
                            invoke('fetchConfluencePage', { id: page.id }).finally(() => {
                              setFetchingPageId('');
                            }),
                          );
                        }}
                      >
                        {text(
                          fetchingPageId === page.id
                            ? 'knowledge.confluenceFetching'
                            : alreadyInLibrary
                              ? 'knowledge.confluenceInLibrary'
                              : savedThisPage
                                ? 'knowledge.confluenceSaved'
                                : 'knowledge.confluenceFetch',
                        )}
                      </Button>
                      {alreadyInLibrary ? <Text>{text('knowledge.confluenceAlreadyInLibrary')}</Text> : null}
                      {queuedThisPage ? <Text>{text('knowledge.uploadQueued')}</Text> : null}
                      {savedThisPage ? <Text>{text('knowledge.confluenceSavedHint')}</Text> : null}
                    </Stack>
                  </ListItem>
                  );
                })}
              </List>
            ) : confluenceSearched ? (
              <Text>{text('knowledge.confluenceEmpty')}</Text>
            ) : null}
            {confluenceSearched ? (
              <Inline space="space.100" alignBlock="center" shouldWrap>
                <Button
                  appearance="subtle"
                  disabled={busy || confluenceList.start === 0}
                  onClick={() =>
                    run(() =>
                      invoke('previewConfluence', {
                        query: confluenceQuery,
                        start: Math.max(0, confluenceList.start - confluenceList.limit),
                      }).then((result) => {
                        setConfluenceCandidates(result?.confluenceCandidates || []);
                        setConfluenceList(result?.confluenceList || confluenceList);
                        return result;
                      }),
                    )
                  }
                >
                  {text('knowledge.confluencePrev')}
                </Button>
                <Button
                  appearance="subtle"
                  disabled={busy || !confluenceList.hasMore}
                  onClick={() =>
                    run(() =>
                      invoke('previewConfluence', {
                        query: confluenceQuery,
                        start: confluenceList.start + confluenceList.limit,
                      }).then((result) => {
                        setConfluenceCandidates(result?.confluenceCandidates || []);
                        setConfluenceList(result?.confluenceList || confluenceList);
                        return result;
                      }),
                    )
                  }
                >
                  {text('knowledge.confluenceNext')}
                </Button>
              </Inline>
            ) : null}
          </Stack>
        ) : null}
        {entryMode === 'upload' ? (
          <Stack space="space.100">
            <FilePicker
              label={text('knowledge.uploadFile')}
              description={text('knowledge.uploadFileDescription')}
              onChange={(files) => {
                const file = (files || []).find((item) => item?.data && item?.name);
                if (!file) {
                  setSelectedFile(null);
                  return;
                }
                if (!invokePayloadFits({ file, kind: 'upload' })) {
                  setSelectedFile(null);
                  setUploadRejected('payload_too_large');
                  return;
                }
                setUploadRejected('');
                setSelectedFile(file);
              }}
            />
            {selectedFile ? (
              <Inline space="space.100" alignBlock="center" shouldWrap>
                <Text>{text('knowledge.selectedFile', { name: selectedFile.name })}</Text>
                <Button appearance="subtle" onClick={() => setSelectedFile(null)}>
                  {text('knowledge.clearSelected')}
                </Button>
              </Inline>
            ) : null}
            <Button
              appearance="primary"
              disabled={busy || !selectedFile}
              onClick={() => {
                const payload = { file: selectedFile, kind: 'upload' };
                if (!invokePayloadFits(payload)) {
                  setUploadRejected('payload_too_large');
                  return;
                }
                run(() =>
                  invoke('submitKnowledgeSource', payload).then((result) => {
                    if (!result?.uploadRejected) {
                      setSelectedFile(null);
                    }
                    return result;
                  }),
                );
              }}
            >
              {text('knowledge.saveUpload')}
            </Button>
          </Stack>
        ) : null}
        {entryMode === 'text' ? (
          <Stack space="space.100">
            <Text>{text('knowledge.textFormat')}</Text>
            <Label labelFor="knowledge-upload-title">{text('knowledge.uploadName')}</Label>
            <Textfield
              id="knowledge-upload-title"
              name="knowledge-upload-title"
              value={uploadTitle}
              placeholder={text('knowledge.uploadName')}
              onChange={(event) => setUploadTitle(typeof event === 'string' ? event : event.target.value)}
            />
            <Label labelFor="knowledge-upload">{text('knowledge.uploadBody')}</Label>
            <TextArea
              id="knowledge-upload"
              name="knowledge-upload"
              minimumRows={16}
              resize="vertical"
              maxHeight="480px"
              isMonospaced
              value={uploadBody}
              onChange={(event) => setUploadBody(typeof event === 'string' ? event : event.target.value)}
            />
            <Text size="small" color="color.text.subtlest">
              {text('knowledge.textCount', { count: uploadBody.length })}
            </Text>
            <Button
              appearance="primary"
              disabled={busy || !uploadTitle.trim() || !uploadBody.trim()}
              onClick={() => {
                const payload = { title: uploadTitle, text: uploadBody, kind: 'text' };
                if (!invokePayloadFits(payload)) {
                  setUploadRejected('payload_too_large');
                  return;
                }
                run(() =>
                  invoke('submitKnowledgeSource', payload).then((result) => {
                    if (!result?.uploadRejected) {
                      setUploadTitle('');
                      setUploadBody('');
                    }
                    return result;
                  }),
                );
              }}
            >
              {text('knowledge.saveText')}
            </Button>
          </Stack>
        ) : null}
        <Stack space="space.100">
          <Heading size="small" as="h3">
            {text('knowledge.savedHeading')}
          </Heading>
          {data.savedDocuments?.length ? (
            <List type="unordered">
              {data.savedDocuments.map((document) => (
                <ListItem key={document.id}>
                  <Stack space="space.050">
                    <Inline space="space.100" alignBlock="center" shouldWrap>
                      <Text weight="semibold">{document.title}</Text>
                      <Lozenge appearance={document.status === 'failed' ? 'removed' : document.status === 'processing' ? 'inprogress' : 'default'}>
                        {text(`knowledge.savedStatus.${document.status}`)}
                      </Lozenge>
                    </Inline>
                    <Text>{text(`knowledge.savedKind.${document.source === 'text' || document.source === 'confluence' ? document.source : 'upload'}`)}</Text>
                    {document.excerpt ? <Text>{String(document.excerpt).slice(0, 120)}</Text> : null}
                    <Inline space="space.100" alignBlock="center" shouldWrap>
                      <Button
                        appearance="primary"
                        disabled={busy || document.status === 'processing'}
                        onClick={() => run(() => invoke('addSavedKnowledge', { id: document.id }))}
                      >
                        {text('knowledge.addThis')}
                      </Button>
                      <Button
                        appearance="subtle"
                        disabled={busy || document.status === 'processing'}
                        onClick={() => run(() => invoke('deleteKnowledgeSource', { id: document.id }))}
                      >
                        {text('knowledge.delete')}
                      </Button>
                    </Inline>
                  </Stack>
                </ListItem>
              ))}
            </List>
          ) : (
            <Text>{text('knowledge.savedEmpty')}</Text>
          )}
          {data.ingestPending ? <Text>{text('knowledge.uploadQueued')}</Text> : null}
          {data.nothingToAdd ? <Text>{text('knowledge.nothingToAdd')}</Text> : null}
          {data.ingestQueued === false ? <Text>{text('knowledge.ingestNotQueued')}</Text> : null}
        </Stack>
      </Stack>
        </TabPanel>
        <TabPanel>
      {data.libraryFiles?.length ? (
        <Box xcss={libraryRowStyles}>
        <Inline space="space.200" alignBlock="start" shouldWrap={false}>
          <Box xcss={libraryNavStyles}>
            <Stack space="space.150">
              {groupLibraryFiles(data.libraryFiles).map((group) => (
                <Stack key={group.folder || 'root'} space="space.100">
                  <Text weight="semibold">{group.folder ? `${group.folder}/` : 'knowledge-base/'}</Text>
                  {group.files.map((file) => (
                    <Box
                      key={file.path}
                      xcss={selectedPath === file.path ? libraryItemSelectedStyles : libraryItemStyles}
                    >
                      <Stack space="space.050">
                        <Pressable
                          xcss={selectedPath === file.path ? libraryOpenSelectedStyles : libraryOpenStyles}
                          onClick={() => openLibraryFile(file.path)}
                        >
                          <Stack space="space.050">
                            <Text color={selectedPath === file.path ? 'color.text.selected' : 'color.link'}>
                              {file.path}
                            </Text>
                            <Text>{file.title}</Text>
                            {file.source ? <Text>{text('knowledge.librarySource', { source: file.source })}</Text> : null}
                          </Stack>
                        </Pressable>
                        {file.deletable ? (
                          <Button
                            appearance="subtle"
                            disabled={busy}
                            onClick={() =>
                              run(() =>
                                invoke('deleteKnowledgeSource', { id: file.id }).then((result) => {
                                  if (selectedPath === file.path) {
                                    setSelectedPath('');
                                    setFileBody('');
                                    setFileNote('');
                                  }
                                  return result;
                                }),
                              )
                            }
                          >
                            {text('knowledge.delete')}
                          </Button>
                        ) : null}
                      </Stack>
                    </Box>
                  ))}
                </Stack>
              ))}
            </Stack>
          </Box>
          <Box xcss={libraryBodyStyles}>
            {selectedPath ? (
              <Stack space="space.100">
                <Heading size="small" as="h2">
                  {selectedPath}
                </Heading>
                {fileNote ? <Text>{fileNote}</Text> : <CodeBlock language="markdown" text={fileBody} showLineNumbers />}
              </Stack>
            ) : (
              <Text>{text('knowledge.libraryPick')}</Text>
            )}
          </Box>
        </Inline>
        </Box>
      ) : (
        <Text>{text('knowledge.libraryEmpty')}</Text>
      )}
        </TabPanel>
        <TabPanel>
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
        </TabPanel>
        <TabPanel>
      <Stack space="space.200">
        <Stack space="space.100">
          <Heading size="small" as="h2">
            {text('knowledge.lintRunHeading')}
          </Heading>
          <Inline space="space.100" alignBlock="center">
            <Button appearance="primary" disabled={busy || !data.compiled} onClick={() => run(() => invoke('lintKnowledge'))}>
              {text('knowledge.lintNow')}
            </Button>
          </Inline>
          {data.lintSkipped ? <Text>{text('knowledge.lintNeedsCorpus')}</Text> : null}
        </Stack>
        <Stack space="space.100">
          <Heading size="small" as="h2">
            {text('knowledge.lintScheduleHeading')}
          </Heading>
          <Text>
            {text('knowledge.lintSchedule', {
              hour: LINT_HOURS[data.lintSchedule?.hour ?? 2]?.label || '02:00',
            })}
          </Text>
          {data.lintSchedule?.lastAt ? (
            <Text>
              {text('knowledge.lintLast', {
                at: data.lintSchedule.lastAt,
                trigger: text(`knowledge.trigger.${data.lintSchedule.lastTrigger}`),
              })}
            </Text>
          ) : (
            <Text>{text('knowledge.lintNever')}</Text>
          )}
          <Label labelFor="knowledge-lint-hour">{text('knowledge.lintHour')}</Label>
          <Select
            appearance="default"
            inputId="knowledge-lint-hour"
            name="knowledge-lint-hour"
            options={LINT_HOURS}
            value={LINT_HOURS[data.lintSchedule?.hour ?? 2]}
            isDisabled={busy}
            onChange={(option) => {
              const hour = Number(option?.value);
              if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
                return;
              }
              run(() => invoke('setKnowledgeLintHour', { hour }));
            }}
          />
          {data.lintHourRejected ? <Text>{text('knowledge.lintHourRejected')}</Text> : null}
        </Stack>
        <Stack space="space.100">
          <Heading size="small" as="h2">
            {text('knowledge.lintResultHeading')}
          </Heading>
          {data.lintSchedule?.stale ? <Text>{text('knowledge.lintStale')}</Text> : null}
          {data.compiled && data.engine?.lint ? (
            <Text>
              {text('knowledge.lint', {
                broken: data.engine.lint.broken ?? 0,
                orphans: data.engine.lint.orphans ?? 0,
                dangling: data.engine.lint.dangling ?? 0,
                findings: data.engine.lint.findings?.length ?? 0,
              })}
            </Text>
          ) : (
            <Text>{text('knowledge.lintNeedsCorpus')}</Text>
          )}
          {data.engine?.lint?.findings?.length ? (
            <List type="unordered">
              {data.engine.lint.findings.map((finding) => (
                <ListItem key={`${finding.kind}:${(finding.pageIds || []).join(',')}`}>
                  <Text>{`${text(`knowledge.finding.${finding.kind}`)} ${finding.note}`}</Text>
                </ListItem>
              ))}
            </List>
          ) : null}
        </Stack>
      </Stack>
        </TabPanel>
      </Tabs>
    </Stack>
  );
};
