import React, { useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';
import {
  Box,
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

const metricColumnStyles = xcss({
  flexGrow: 1,
  minWidth: '120px',
});

const formatCount = (value) => Number(value).toLocaleString('en-US');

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

const ProblemLink = ({ problemId, navigate }) => (
  <Pressable onClick={() => navigate(`/problem-resolution/${problemId}`)}>
    <Text color="color.link">{problemId}</Text>
  </Pressable>
);

const TicketLink = ({ ticketKey, navigate }) => (
  <Pressable onClick={() => navigate(`/ticket-intelligence/${ticketKey}`)}>
    <Text color="color.link">{ticketKey}</Text>
  </Pressable>
);

const Member = ({ member, navigate, text }) => (
  <Inline space="space.050" alignBlock="center" shouldWrap>
    <Text>{text(`incident.source.${member.source}`)}</Text>
    {member.source === 'problem' ? (
      <ProblemLink problemId={member.id} navigate={navigate} />
    ) : member.source === 'jsm_ticket' ? (
      <TicketLink ticketKey={member.id} navigate={navigate} />
    ) : (
      <Text>{member.id}</Text>
    )}
    {member.title && member.title !== member.id ? <Text>{text(member.title)}</Text> : null}
  </Inline>
);

export const IncidentIntelligence = () => {
  const { navigate } = useAppNavigation();
  const { text } = useText();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setError(null);
    setData(null);
    invoke('getIncidentIntelligence')
      .then((result) => {
        if (active) {
          setData(result);
        }
      })
      .catch((caught) => {
        if (!active) {
          return;
        }
        setError(caught instanceof Error ? caught.message : text('incident.couldNotLoad'));
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  if (error) {
    return (
      <SectionMessage
        appearance="error"
        title={text('incident.unavailable')}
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
    return <Spinner size="large" label={text('incident.loading')} />;
  }

  if (data.source?.kind === 'unavailable') {
    return (
      <Stack space="space.300">
        <Heading size="medium" as="h1">
          {text('nav.incidentIntelligence')}
        </Heading>
        <SectionMessage appearance="warning" title={text('workspace.blockedTitle')}>
          <Text>{text(`workspace.blocked.${data.source.reason}`)}</Text>
        </SectionMessage>
      </Stack>
    );
  }

  return (
    <Stack space="space.300">
      <Heading size="medium" as="h1">
        {text('nav.incidentIntelligence')}
      </Heading>
      <SectionMessage appearance="information" title={text('incident.correlationTitle')}>
        <Text>{text('incident.notRootCause')}</Text>
      </SectionMessage>
      <Inline space="space.100" alignBlock="center" shouldWrap>
        {(data.indexes || []).map((item) => (
          <Inline key={item.kind} space="space.100" alignBlock="center">
            <Lozenge appearance={item.connected ? 'success' : 'default'}>
              {text(item.connected ? 'workspace.connected' : 'workspace.notConnected')}
            </Lozenge>
            <Text>{text(`workspace.index.${item.kind}`)}</Text>
          </Inline>
        ))}
      </Inline>
      <Inline shouldWrap space="space.200" alignBlock="start">
        {(data.metrics || []).map((metric) => (
          <Box key={metric.key} xcss={metricColumnStyles}>
            <Metric label={text(metric.label)} value={metric.value} />
          </Box>
        ))}
      </Inline>

      <Stack space="space.200">
        <Heading size="small" as="h2">
          {text('incident.clusters')}
        </Heading>
        <Text>{text('incident.clusterNote')}</Text>
        {data.clusters?.length ? (
          data.clusters.map((cluster, index) => (
            <Stack key={cluster.id} space="space.050">
              <Text weight="semibold">
                {text('incident.clusterGroup', {
                  index: index + 1,
                  terms: (cluster.terms || []).join(', '),
                })}
              </Text>
              <List type="unordered">
                {cluster.members.map((member) => (
                  <ListItem key={`${cluster.id}-${member.id}`}>
                    <Member member={member} navigate={navigate} text={text} />
                  </ListItem>
                ))}
              </List>
            </Stack>
          ))
        ) : (
          <Text>{text('incident.noClusters')}</Text>
        )}
      </Stack>

      <Stack space="space.100">
        <Heading size="small" as="h2">
          {text('incident.links')}
        </Heading>
        {data.links?.length ? (
          <List type="unordered">
            {data.links.map((link) => (
              <ListItem key={`${link.relation}-${link.from}-${link.to}-${link.problemId || ''}`}>
                <Inline space="space.050" alignBlock="center" shouldWrap>
                  <Text>
                    {link.self
                      ? text('incident.selfLink', { id: link.from })
                      : text('incident.link', {
                          from: link.from,
                          to: link.to,
                          relation: text(`incident.relation.${link.relation}`),
                        })}
                  </Text>
                  {link.problemId ? <ProblemLink problemId={link.problemId} navigate={navigate} /> : null}
                </Inline>
              </ListItem>
            ))}
          </List>
        ) : (
          <Text>{text('incident.noLinks')}</Text>
        )}
      </Stack>

      <Stack space="space.100">
        <Heading size="small" as="h2">
          {text('incident.duplicates')}
        </Heading>
        {data.duplicates?.length ? (
          <List type="unordered">
            {data.duplicates.map((item) => (
              <ListItem key={`${item.evidenceType}-${item.id}`}>
                <Inline space="space.050" alignBlock="center" shouldWrap>
                  <Text>
                    {text('incident.duplicate', {
                      id: item.id,
                      kind: text(`incident.source.${item.evidenceType}`),
                    })}
                  </Text>
                  {item.problemIds.map((problemId) => (
                    <ProblemLink key={problemId} problemId={problemId} navigate={navigate} />
                  ))}
                </Inline>
              </ListItem>
            ))}
          </List>
        ) : (
          <Text>{text('incident.noDuplicates')}</Text>
        )}
      </Stack>

      <Stack space="space.100">
        <Heading size="small" as="h2">
          {text('incident.timeline')}
        </Heading>
        <Text>{text('incident.timelineNote')}</Text>
        {data.timeline?.length ? (
          <List type="ordered">
            {data.timeline.map((item) => (
              <ListItem key={`${item.problemId}-${item.id}-${item.summary}`}>
                <Inline space="space.050" alignBlock="center" shouldWrap>
                  <Text>{text('incident.timelineItem', { id: item.id, summary: text(item.summary) })}</Text>
                  <ProblemLink problemId={item.problemId} navigate={navigate} />
                </Inline>
              </ListItem>
            ))}
          </List>
        ) : (
          <Text>{text('incident.noTimeline')}</Text>
        )}
      </Stack>

      <Stack space="space.100">
        <Heading size="small" as="h2">
          {text('incident.components')}
        </Heading>
        <Text>{text('incident.componentsNote')}</Text>
        {data.components?.length ? (
          data.components.map((component) => (
            <Stack key={component.name} space="space.050">
              <Text weight="semibold">{text(component.name)}</Text>
              <Inline space="space.050" alignBlock="center" shouldWrap>
                {component.tickets.map((ticketKey) => (
                  <TicketLink key={ticketKey} ticketKey={ticketKey} navigate={navigate} />
                ))}
                {component.problemIds.map((problemId) => (
                  <ProblemLink key={problemId} problemId={problemId} navigate={navigate} />
                ))}
              </Inline>
            </Stack>
          ))
        ) : (
          <Text>{text('incident.noComponents')}</Text>
        )}
        <Text>{text('incident.versionUnknown')}</Text>
        <Text>{text('incident.customerUnknown')}</Text>
      </Stack>

      <Stack space="space.100">
        <Heading size="small" as="h2">
          {text('incident.records')}
        </Heading>
        {data.records?.length ? (
          <List type="unordered">
            {data.records.map((item) => (
              <ListItem key={`${item.problemId}-${item.id}`}>
                <Inline space="space.050" alignBlock="center" shouldWrap>
                  <Text>{text('incident.record', { title: text(item.title), status: text(item.status) })}</Text>
                  <ProblemLink problemId={item.problemId} navigate={navigate} />
                </Inline>
              </ListItem>
            ))}
          </List>
        ) : (
          <Text>{text('incident.noRecords')}</Text>
        )}
      </Stack>
    </Stack>
  );
};
