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
  Pressable,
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

const TicketDirectory = () => {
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
        setError(caught instanceof Error ? caught.message : text('ticket.couldNotLoad'));
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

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

  if (data.source?.kind === 'unavailable') {
    return (
      <Stack space="space.200">
        <Heading size="medium" as="h1">
          {text('nav.ticketIntelligence')}
        </Heading>
        <SectionMessage appearance="warning" title={text('workspace.blockedTitle')}>
          <Text>{text(`workspace.blocked.${data.source.reason}`)}</Text>
        </SectionMessage>
      </Stack>
    );
  }

  const tickets = Array.isArray(data.tickets) ? data.tickets : [];
  return (
    <Stack space="space.200">
      <Heading size="medium" as="h1">
        {text('nav.ticketIntelligence')}
      </Heading>
      <Text>{text('ticket.directoryBody')}</Text>
      {tickets.length ? (
        <List type="unordered">
          {tickets.map((ticket) => (
            <ListItem key={ticket.key}>
              <Pressable onClick={() => navigate(`/ticket-intelligence/${encodeURIComponent(ticket.key)}`)}>
                <Text color="color.link">{`${ticket.key} · ${text(ticket.summary)}`}</Text>
              </Pressable>
            </ListItem>
          ))}
        </List>
      ) : (
        <Text>{text('ticket.directoryEmpty')}</Text>
      )}
    </Stack>
  );
};

const TicketDetail = ({ ticketKey }) => {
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

  if (!data.found) {
    const siteBlocked = data.source?.kind === 'unavailable'
      && (data.reason === 'permission_denied' || data.reason === 'jsm_not_connected');
    const choose = data.reason === 'ticket_key_required';
    const deniedTicket = data.reason === 'permission_denied' && !siteBlocked;
    const title = siteBlocked
      ? 'workspace.blockedTitle'
      : choose
        ? 'ticket.chooseTitle'
        : deniedTicket
          ? 'ticket.permissionDenied'
          : 'ticket.notFound';
    const body = siteBlocked
      ? text(`workspace.blocked.${data.reason}`)
      : choose
        ? text('ticket.chooseBody')
        : deniedTicket
          ? text('ticket.permissionDeniedBody')
          : text('common.notFound', { id: data.ticketKey || ticketKey });
    return (
      <Stack space="space.200">
        <SectionMessage
          appearance={siteBlocked || deniedTicket ? 'warning' : 'information'}
          title={text(title)}
          actions={
            <SectionMessageAction onClick={() => navigate('/service-workspace')}>
              {text('common.backToWorkspace')}
            </SectionMessageAction>
          }
        >
          <Text>{body}</Text>
        </SectionMessage>
      </Stack>
    );
  }

  const ticket = data.ticket;
  const sections = ticketSections(ticket);
  const hasBody =
    sections.description || sections.understanding || sections.evidence || sections.conclusion;
  const canContinue = Boolean(ticket.problemId) || data.source?.kind === 'jsm';
  const ticketContext = Array.isArray(ticket.context)
    ? ticket.context.filter((item) => item?.label && item?.value).map((item) => ({ label: item.label, value: item.value }))
    : [];
  const openInvestigation = () => {
    if (ticket.problemId) {
      navigate(`/problem-resolution/${ticket.problemId}`);
      return;
    }
    invoke('openProblem', {
      problemId: `PRB-${ticket.key}`,
      ticketKey: ticket.key,
      summary: ticket.summary,
      description: ticket.description || '',
      context: ticketContext,
    }).then((result) => {
      if (result?.found && result.source?.kind === 'sql') {
        navigate(`/problem-resolution/PRB-${ticket.key}`);
      }
    });
  };
  const linkCandidate = () => {
    invoke('linkProblemTicket', {
      problemId: ticket.candidateProblemId,
      ticketKey: ticket.key,
    }).then((result) => {
      if (result?.found && result.source?.kind === 'sql') {
        navigate(`/problem-resolution/${ticket.candidateProblemId}`);
      }
    });
  };

  if (!hasBody) {
    return (
      <Stack space="space.300">
        <TicketHeader ticket={ticket} />
        <SectionMessage appearance="information" title={text('ticket.noUnderstanding')}>
          <Text>{text('ticket.noUnderstandingBody')}</Text>
        </SectionMessage>
      </Stack>
    );
  }

  return (
    <Stack space="space.300">
      <TicketHeader ticket={ticket} />
      {ticket.candidateProblemId && !ticket.problemId ? (
        <SectionMessage appearance="information" title={text('ticket.candidateTitle')}>
          <Stack space="space.100">
            <Text>{text('ticket.candidateBody', { id: ticket.candidateProblemId })}</Text>
            <Inline space="space.100">
              <Button appearance="primary" onClick={linkCandidate}>
                {text('ticket.linkCandidate')}
              </Button>
              <Button appearance="default" onClick={openInvestigation}>
                {text('ticket.createProblem')}
              </Button>
            </Inline>
          </Stack>
        </SectionMessage>
      ) : canContinue && !sections.conclusion ? (
        <Button appearance="primary" onClick={openInvestigation}>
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

      {ticket.slaRisk ? (
        <Stack space="space.100">
          <Heading size="small" as="h2">
            {text('ticket.slaRisk')}
          </Heading>
          <Lozenge appearance={ticket.slaRisk.level === 'breached' ? 'removed' : ticket.slaRisk.level === 'watch' ? 'warning' : 'success'}>
            {text(`ticket.slaLevel.${ticket.slaRisk.level}`)}
          </Lozenge>
          <Text size="small" color="color.text.subtle">
            {text(ticket.slaRisk.basis)}
          </Text>
          {(ticket.slaRisk.reasons || []).map((reason) => (
            <Text key={reason} size="small">
              {text(reason)}
            </Text>
          ))}
        </Stack>
      ) : null}

      {ticket.comments?.length ? (
        <Stack space="space.100">
          <Heading size="small" as="h2">
            {text('ticket.comments')}
          </Heading>
          <List type="unordered">
            {ticket.comments.map((comment) => (
              <ListItem key={comment.id || comment.body}>
                <Text>{comment.author ? `${comment.author}: ${comment.body}` : comment.body}</Text>
              </ListItem>
            ))}
          </List>
        </Stack>
      ) : null}

      {ticket.attachments?.length ? (
        <Stack space="space.100">
          <Heading size="small" as="h2">
            {text('ticket.attachments')}
          </Heading>
          <List type="unordered">
            {ticket.attachments.map((item) => (
              <ListItem key={item.id}>
                <Text>{text('ticket.attachmentItem', { name: item.filename, type: item.mimeType || 'file', size: item.size })}</Text>
              </ListItem>
            ))}
          </List>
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
              {canContinue ? (
                <Button appearance="primary" onClick={openInvestigation}>
                  {text('ticket.startAnalysis')}
                </Button>
              ) : null}
            </Stack>
          </Box>
        </Stack>
      ) : null}
    </Stack>
  );
};

export const TicketIntelligence = ({ ticketKey }) => {
  if (!ticketKey) {
    return <TicketDirectory />;
  }
  return <TicketDetail ticketKey={ticketKey} />;
};
