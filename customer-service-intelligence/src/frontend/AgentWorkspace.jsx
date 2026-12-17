import React, { useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';
import {
  Button,
  Heading,
  Inline,
  List,
  ListItem,
  Lozenge,
  SectionMessage,
  Stack,
  Text,
  Textfield,
} from '@forge/react';
import { useAppNavigation } from './navigation';
import { useText } from './text';

export const AgentWorkspace = () => {
  const { navigate } = useAppNavigation();
  const { text } = useText();
  const [pack, setPack] = useState(null);
  const [problemId, setProblemId] = useState('');
  const [ticketKey, setTicketKey] = useState('');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState([]);
  const [groups, setGroups] = useState(null);
  const [indexes, setIndexes] = useState(null);
  const [notice, setNotice] = useState('');
  const [wikiHits, setWikiHits] = useState([]);
  const [wikiNote, setWikiNote] = useState('');
  const [agentRun, setAgentRun] = useState(null);

  useEffect(() => {
    let active = true;
    invoke('getDomainPack').then((result) => {
      if (active) {
        setPack(result);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const openInvestigation = () => {
    const id = problemId.trim();
    if (!id) {
      return;
    }
    setNotice('');
    invoke('openProblem', { problemId: id, ticketKey: ticketKey.trim() || undefined }).then((result) => {
      if (result?.source?.kind === 'sql' && result.found) {
        navigate(`/problem-resolution/${id}`);
        return;
      }
      setNotice(result?.reason || 'jsm_not_connected');
    });
  };

  const applyRun = (result) => {
    if (result?.source?.kind === 'sql' && result.found) {
      setAgentRun(result.problem);
      setNotice('');
      return;
    }
    setAgentRun(null);
    setNotice(result?.reason || 'jsm_not_connected');
  };

  const execute = () => {
    const id = problemId.trim();
    if (!id) {
      return;
    }
    invoke('runAgent', { problemId: id }).then(applyRun);
  };

  const decide = (hitId, accept) => {
    const id = problemId.trim();
    const run = (agentRun?.agentRuns || []).find((item) => item.status === 'awaiting_approval');
    if (!id || !run) {
      return;
    }
    invoke('decideAgentHit', { problemId: id, runId: run.id, hitId, accept }).then(applyRun);
  };

  const search = () => {
    setWikiHits([]);
    setWikiNote('');
    if (query.trim()) {
      invoke('searchWiki', { query }).then((result) => {
        setWikiHits(result?.hits || []);
        setWikiNote(result?.compiled ? '' : result?.source?.reason || 'no_corpus');
      });
    }
    const id = problemId.trim();
    if (!id) {
      return;
    }
    setHits([]);
    setGroups(null);
    invoke('searchProblemEvidence', { problemId: id, query }).then((result) => {
      setHits(result?.hits || []);
      setGroups(result?.byIndex || null);
      if (result?.indexes) {
        setIndexes(result.indexes);
      }
      if (result?.source?.kind === 'unavailable') {
        setNotice(result.reason || 'jsm_not_connected');
      } else {
        setNotice('');
      }
    });
  };

  const shownIndexes = indexes || (pack?.indexes || []).map((item) => ({
    ...item,
    connected: item.storage === 'adapter',
  }));
  const groupedHits = groups
    ? ['keyword', 'vector', 'graph'].map((kind) => ({ kind, hits: groups[kind] || [] }))
    : null;
  const wikiReasonKey = wikiNote ? `knowledge.reason.${wikiNote}` : '';
  const wikiReason = wikiReasonKey && text(wikiReasonKey) !== wikiReasonKey ? text(wikiReasonKey) : wikiNote;

  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Heading size="medium" as="h1">
          {text('nav.agentWorkspace')}
        </Heading>
        <Text>{text('workspace.entry')}</Text>
      </Stack>
      {notice ? (
        <SectionMessage appearance="warning" title={text('workspace.blockedTitle')}>
          <Text>{text(`workspace.blocked.${notice}`)}</Text>
        </SectionMessage>
      ) : null}
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Textfield value={problemId} placeholder={text('workspace.problemId')} onChange={(event) => setProblemId(event.target.value)} />
        <Textfield value={ticketKey} placeholder={text('workspace.ticketKey')} onChange={(event) => setTicketKey(event.target.value)} />
        <Button appearance="primary" onClick={openInvestigation}>
          {text('workspace.open')}
        </Button>
        <Button appearance="primary" onClick={execute}>
          {text('workspace.run')}
        </Button>
      </Inline>
      {agentRun ? (
        <Stack space="space.100">
          <Heading size="small" as="h2">
            {text(agentRun.agentRuns?.some((item) => item.status === 'awaiting_approval') ? 'workspace.awaiting' : 'workspace.runCompleted')}
          </Heading>
          {(agentRun.gapHits || []).filter((hit) => hit.decision === 'pending').length ? (
            (agentRun.gapHits || [])
              .filter((hit) => hit.decision === 'pending')
              .map((hit) => (
                <Inline key={hit.id} space="space.100" alignBlock="center" shouldWrap>
                  <Text>{text('problem.pendingHit', { id: hit.sourceObjectId, summary: hit.summary })}</Text>
                  <Button appearance="primary" onClick={() => decide(hit.id, true)}>
                    {text('workspace.approve')}
                  </Button>
                  <Button appearance="subtle" onClick={() => decide(hit.id, false)}>
                    {text('workspace.reject')}
                  </Button>
                </Inline>
              ))
          ) : (
            <Text>{text('workspace.noPending')}</Text>
          )}
        </Stack>
      ) : null}
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Textfield value={query} placeholder={text('workspace.query')} onChange={(event) => setQuery(event.target.value)} />
        <Button appearance="default" onClick={search}>
          {text('workspace.search')}
        </Button>
      </Inline>
      {groupedHits ? (
        groupedHits.map((group) => (
          <Stack key={group.kind} space="space.100">
            <Heading size="small" as="h3">
              {text(`workspace.indexName.${group.kind}`)}
            </Heading>
            {group.hits.length ? (
              <List type="unordered">
                {group.hits.map((hit) => (
                  <ListItem key={`${group.kind}-${hit.source}-${hit.id}`}>
                    <Text>
                      {text('workspace.hit', {
                        source: text(`workspace.source.${hit.source}`),
                        title: text(hit.title),
                        status: hit.status ? text(hit.status) : '',
                      })}
                    </Text>
                  </ListItem>
                ))}
              </List>
            ) : (
              <Text>{text('workspace.noHits')}</Text>
            )}
          </Stack>
        ))
      ) : hits.length ? (
        <List type="unordered">
          {hits.map((hit) => (
            <ListItem key={`${hit.source}-${hit.id}`}>
              <Text>
                {text('workspace.hit', {
                  source: text(`workspace.source.${hit.source}`),
                  title: text(hit.title),
                  status: hit.status ? text(hit.status) : '',
                })}
              </Text>
            </ListItem>
          ))}
        </List>
      ) : null}
      {wikiHits.length || wikiNote ? (
        <Stack space="space.100">
          <Heading size="small" as="h3">
            {text('workspace.indexName.wiki')}
          </Heading>
          {wikiNote ? <Text>{wikiReason}</Text> : null}
          {wikiHits.length ? (
            <List type="unordered">
              {wikiHits.map((hit) => (
                <ListItem key={hit.pageId}>
                  <Text>{`${hit.title} — ${hit.summary}`}</Text>
                </ListItem>
              ))}
            </List>
          ) : null}
        </Stack>
      ) : null}
      <Stack space="space.100">
        <Heading size="small" as="h2">
          {text('workspace.indexes')}
        </Heading>
        {shownIndexes.map((item) => (
          <Inline key={item.kind} space="space.100" alignBlock="center">
            <Lozenge appearance={item.connected ? 'success' : 'default'}>
              {text(item.connected ? 'workspace.connected' : 'workspace.notConnected')}
            </Lozenge>
            <Text>{text(`workspace.index.${item.kind}`)}</Text>
          </Inline>
        ))}
      </Stack>
      <Stack space="space.100">
        <Heading size="small" as="h2">
          {text('workspace.sources')}
        </Heading>
        <Text>{(pack?.evidenceSources || []).map((source) => text(`workspace.source.${source}`)).join(', ')}</Text>
      </Stack>
    </Stack>
  );
};
