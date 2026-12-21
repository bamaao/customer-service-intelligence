import React, { useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';
import {
  Box,
  DynamicTable,
  Heading,
  Icon,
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

const PRODUCT_APPEARANCE = {
  warning: 'warning',
  success: 'success',
  neutral: 'neutral',
};

const metricColumnStyles = xcss({
  flexGrow: 1,
  minWidth: '120px',
});

const Metric = ({ label, value }) => (
  <Stack space="space.050" alignInline="start">
    <Text size="small" color="color.text.subtlest">
      {label}
    </Text>
    <Heading size="xlarge" as="div">
      {String(value)}
    </Heading>
  </Stack>
);

const ProblemLink = ({ summary, problemId, navigate }) => (
  <Inline space="space.050" alignBlock="center">
    <Text>{`${summary} —`}</Text>
    <Pressable onClick={() => navigate(`/problem-resolution/${problemId}`)}>
      <Text color="color.link">{problemId}</Text>
    </Pressable>
  </Inline>
);

const buildProductRows = (products, text) =>
  products.map((product) => ({
    key: product.name,
    cells: [
      { key: product.name, content: text(product.name) },
      { key: product.version, content: text(product.version) },
      {
        key: `${product.status}-${product.name}`,
        content: (
          <Lozenge appearance={PRODUCT_APPEARANCE[product.tone] || 'neutral'}>
            {text(product.status)}
          </Lozenge>
        ),
      },
    ],
  }));

export const Customer360 = ({ customerId }) => {
  const { navigate } = useAppNavigation();
  const { text } = useText();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setError(null);
    setData(null);

    invoke('getCustomer360', { customerId })
      .then((result) => {
        if (active) {
          setData(result);
        }
      })
      .catch((caught) => {
        if (!active) {
          return;
        }
        setError(caught instanceof Error ? caught.message : text('customer.couldNotLoad'));
      });

    return () => {
      active = false;
    };
  }, [customerId, reloadKey]);

  if (error) {
    return (
      <SectionMessage
        appearance="error"
        title={text('customer.unavailable')}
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
    return <Spinner size="large" label={text('customer.loading')} />;
  }

  const blocked = data.source?.kind === 'unavailable' ? data.source.reason : null;
  if (blocked) {
    return (
      <SectionMessage appearance="warning" title={text('workspace.blockedTitle')}>
        <Text>{text(`workspace.blocked.${blocked}`)}</Text>
      </SectionMessage>
    );
  }

  if (!data.found && data.reason === 'no_organization') {
    return (
      <SectionMessage appearance="information" title={text('customer.noOrganization')}>
        <Text>{text('customer.noOrganizationBody')}</Text>
      </SectionMessage>
    );
  }

  if (!data.found && data.customers?.length) {
    return (
      <Stack space="space.200">
        <Heading size="medium" as="h1">
          {text('customer.reporters')}
        </Heading>
        <Text>{text('customer.reporterDirectory')}</Text>
        <List type="unordered">
          {data.customers.map((item) => (
            <ListItem key={item.id}>
              <Pressable onClick={() => navigate(`/customer-360/${encodeURIComponent(item.id)}`)}>
                <Text color="color.link">{`${item.name} · ${item.open}`}</Text>
              </Pressable>
            </ListItem>
          ))}
        </List>
      </Stack>
    );
  }

  if (!data.found) {
    return (
      <SectionMessage appearance="warning" title={text('customer.notFound')}>
        <Text>{text('common.notFound', { id: data.customerId || customerId })}</Text>
      </SectionMessage>
    );
  }

  const customer = data.customer;
  const explain = (item) =>
    text(item.basis, item.count == null ? undefined : { count: item.count, confirmed: item.confirmed });

  return (
    <Stack space="space.300">
      <Inline spread="space-between" alignBlock="center">
        <Inline space="space.150" alignBlock="center">
          <Icon glyph="office-building" label="" size="medium" />
          <Stack space="space.050">
            <Heading size="medium" as="h1">
              {customer.name}
            </Heading>
            <Text color="color.text.subtle">{`${text(customer.segment)} · ${text(customer.plan)}`}</Text>
          </Stack>
        </Inline>
        <Lozenge appearance={customer.statusTone || 'success'}>{text(customer.status)}</Lozenge>
      </Inline>

      <Inline shouldWrap space="space.200" alignBlock="start">
        {customer.metrics.map((metric) => (
          <Box key={metric.key} xcss={metricColumnStyles}>
            <Metric label={text(metric.label)} value={metric.value} />
          </Box>
        ))}
      </Inline>

      <Stack space="space.150">
        <Heading size="small" as="h2">
          {text('customer.products')}
        </Heading>
        <DynamicTable
          label={text('customer.products')}
          head={{
            cells: [
              { key: 'name', content: text('customer.product') },
              { key: 'version', content: text('customer.version') },
              { key: 'status', content: text('customer.status') },
            ],
          }}
          rows={buildProductRows(customer.products, text)}
          emptyView={<Text>{text('customer.noProducts')}</Text>}
        />
      </Stack>

      <Stack space="space.100">
        <Heading size="small" as="h2">
          {text('customer.recentProblems')}
        </Heading>
        {customer.recentProblems.length ? (
          <List type="unordered">
            {customer.recentProblems.map((problem) => (
              <ListItem key={problem.problemId}>
                <ProblemLink
                  summary={text(problem.summary)}
                  problemId={problem.problemId}
                  navigate={navigate}
                />
              </ListItem>
            ))}
          </List>
        ) : (
          <Text>{text('customer.noProblems')}</Text>
        )}
      </Stack>

      <Stack space="space.100">
        <Heading size="small" as="h2">
          {text('customer.incidents')}
        </Heading>
        {customer.incidents.length ? (
        <List type="unordered">
          {customer.incidents.map((incident) => (
            <ListItem key={incident.id}>
              <Inline space="space.050" alignBlock="center" shouldWrap>
                <Text>{`${text(incident.summary)} — ${incident.id}`}</Text>
                {incident.problemId ? (
                  <Pressable onClick={() => navigate(`/problem-resolution/${incident.problemId}`)}>
                    <Text color="color.link">{incident.problemId}</Text>
                  </Pressable>
                ) : null}
              </Inline>
            </ListItem>
          ))}
        </List>
        ) : (
          <Text>{text('customer.noIncidents')}</Text>
        )}
      </Stack>

      {customer.trends?.length ? (
        <Stack space="space.100">
          <Heading size="small" as="h2">
            {text('customer.trends')}
          </Heading>
          {customer.trends.map((item) => (
            <Stack key={item.key} space="space.050">
              <Text>{`${text(item.label)}: ${item.count}`}</Text>
              <Text size="small" color="color.text.subtle">
                {text(item.basis)}
              </Text>
            </Stack>
          ))}
        </Stack>
      ) : null}

      <Stack space="space.150">
        <Heading size="small" as="h2">
          {text('customer.sla')}
        </Heading>
        {customer.sla.map((item) => (
          <Stack key={item.product} space="space.050">
            <Inline spread="space-between" alignBlock="center">
              <Text weight="semibold">{text(item.product)}</Text>
              <Lozenge appearance={PRODUCT_APPEARANCE[item.tone] || 'neutral'}>{text(item.status)}</Lozenge>
            </Inline>
            <Text size="small" color="color.text.subtle">
              {explain(item)}
            </Text>
          </Stack>
        ))}
      </Stack>

      <Stack space="space.150">
        <Heading size="small" as="h2">
          {text('customer.risk')}
        </Heading>
        <Lozenge appearance={customer.risk.tone || 'warning'}>{text(customer.risk.label)}</Lozenge>
        <Text>{customer.risk.basis ? explain(customer.risk) : text(customer.risk.text)}</Text>
      </Stack>
    </Stack>
  );
};
