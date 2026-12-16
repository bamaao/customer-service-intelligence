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
  const [notice, setNotice] = useState('');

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

  const search = () => {
    const id = problemId.trim();
    if (!id) {
      return;
    }
    setHits([]);
    invoke('searchProblemEvidence', { problemId: id, query }).then((result) => {
      setHits(result?.hits || []);
      if (result?.source?.kind === 'sample') {
        setNotice(result.reason || 'jsm_not_connected');
      }
    });
  };

  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Heading size="medium" as="h1">
          {text('nav.agentWorkspace')}
        </Heading>
        <Text>{text('workspace.entry')}</Text>
      </Stack>
      {notice ? (
        <SectionMessage appearance="information" title={text('workspace.sampleTitle')}>
          <Text>{text(`workspace.sample.${notice}`)}</Text>
        </SectionMessage>
      ) : null}
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Textfield value={problemId} placeholder={text('workspace.problemId')} onChange={(event) => setProblemId(event.target.value)} />
        <Textfield value={ticketKey} placeholder={text('workspace.ticketKey')} onChange={(event) => setTicketKey(event.target.value)} />
        <Button appearance="primary" onClick={openInvestigation}>
          {text('workspace.open')}
        </Button>
      </Inline>
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Textfield value={query} placeholder={text('workspace.query')} onChange={(event) => setQuery(event.target.value)} />
        <Button appearance="default" onClick={search}>
          {text('workspace.search')}
        </Button>
      </Inline>
      {hits.length ? (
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
      <Stack space="space.100">
        <Heading size="small" as="h2">
          {text('workspace.indexes')}
        </Heading>
        {(pack?.indexes || []).map((item) => (
          <Inline key={item.kind} space="space.100" alignBlock="center">
            <Lozenge appearance={item.storage === 'external' ? 'default' : 'inprogress'}>{text(`workspace.storage.${item.storage}`)}</Lozenge>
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
