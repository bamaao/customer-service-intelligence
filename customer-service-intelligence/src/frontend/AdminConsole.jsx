import React, { useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';
import {
  Button,
  CheckboxGroup,
  Heading,
  Lozenge,
  SectionMessage,
  SectionMessageAction,
  Spinner,
  Stack,
  Text,
  Textfield,
} from '@forge/react';
import { useText } from './text';

function selectedProjectKeys(next) {
  if (Array.isArray(next)) {
    return next.map((item) => String(item)).filter(Boolean);
  }
  if (Array.isArray(next?.target?.value)) {
    return next.target.value.map((item) => String(item)).filter(Boolean);
  }
  return [];
}

export const AdminConsole = () => {
  const { text } = useText();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [retentionDays, setRetentionDays] = useState('0');
  const [maxSearches, setMaxSearches] = useState('32');
  const [selectedKeys, setSelectedKeys] = useState([]);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    setError(null);
    setData(null);
    invoke('getAdminConsole')
      .then((result) => {
        if (active) {
          setData(result);
          setRetentionDays(String(result?.governance?.retentionDays ?? 0));
          setMaxSearches(String(result?.governance?.maxSearches ?? 32));
          setSelectedKeys(result?.governance?.projectKeys || []);
        }
      })
      .catch((caught) => {
        if (!active) {
          return;
        }
        setError(caught instanceof Error ? caught.message : text('admin.couldNotLoad'));
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  if (error) {
    return (
      <SectionMessage
        appearance="error"
        title={text('admin.unavailable')}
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
    return <Spinner size="large" label={text('admin.loading')} />;
  }

  const listed = data.projects || [];
  const extras = selectedKeys.filter((key) => !listed.some((project) => project.key === key));
  const projectOptions = [
    ...listed.map((project) => ({
      label: `${project.name} (${project.key})`,
      value: project.key,
    })),
    ...extras.map((key) => ({ label: key, value: key })),
  ];

  return (
    <Stack space="space.300">
      <Heading size="medium" as="h1">
        {text('nav.admin')}
      </Heading>
      <Text>{text('admin.body')}</Text>
      <Stack space="space.100">
        <Heading size="small" as="h2">
          {text('admin.installation')}
        </Heading>
        <Lozenge appearance={data.installed ? 'success' : 'neutral'}>
          {text(data.installed ? 'admin.installed' : 'admin.notInstalled')}
        </Lozenge>
      </Stack>
      <Stack space="space.100">
        <Heading size="small" as="h2">
          {text('admin.connectors')}
        </Heading>
        {(data.connectors || []).map((item) => (
          <Stack key={item.id} space="space.050">
            <Text weight="semibold">{text(item.label)}</Text>
            <Text size="small" color="color.text.subtle">
              {text(item.detail)}
            </Text>
          </Stack>
        ))}
      </Stack>
      <Stack space="space.100">
        <Heading size="small" as="h2">
          {text('admin.models')}
        </Heading>
        <Text>{text(data.compiler ? 'admin.compilerOn' : 'admin.compilerOff')}</Text>
        <Text>{text(data.embedder ? 'admin.embedderOn' : 'admin.embedderOff')}</Text>
        <Text>{text(data.vectorIndex ? 'admin.vectorOn' : 'admin.vectorOff')}</Text>
      </Stack>
      <Stack space="space.100">
        <Heading size="small" as="h2">
          {text('admin.governance')}
        </Heading>
        <Text>{text('admin.projects')}</Text>
        {projectOptions.length > 0 ? (
          <CheckboxGroup
            name="jira-projects"
            options={projectOptions}
            value={selectedKeys}
            onChange={(next) => setSelectedKeys(selectedProjectKeys(next))}
          />
        ) : (
          <Text size="small" color="color.text.subtle">
            {text('admin.projectsEmpty')}
          </Text>
        )}
        <Text size="small" color="color.text.subtle">
          {text('admin.projectKeys')}
        </Text>
        <Textfield
          value={retentionDays}
          placeholder={text('admin.retentionDays')}
          onChange={(event) => setRetentionDays(event.target.value)}
        />
        <Text size="small" color="color.text.subtle">
          {text('admin.retentionDays')}
        </Text>
        <Textfield
          value={maxSearches}
          placeholder={text('admin.maxSearches')}
          onChange={(event) => setMaxSearches(event.target.value)}
        />
        <Text size="small" color="color.text.subtle">
          {text('admin.maxSearches')}
        </Text>
        <Button
          appearance="primary"
          isDisabled={busy}
          onClick={() => {
            setBusy(true);
            setNotice('');
            invoke('setGovernance', {
              retentionDays: Number(retentionDays),
              maxSearches: Number(maxSearches),
              projectKeys: selectedKeys,
            })
              .then(() => setNotice('admin.governanceSaved'))
              .catch((caught) => setError(caught instanceof Error ? caught.message : text('admin.couldNotLoad')))
              .finally(() => setBusy(false));
          }}
        >
          {text('admin.saveGovernance')}
        </Button>
        <Button
          appearance="subtle"
          isDisabled={busy}
          onClick={() => {
            setBusy(true);
            setNotice('');
            invoke('purgeDerivedReports')
              .then((result) => setNotice(result?.deleted ? 'admin.purgeDeleted' : 'admin.purgeKept'))
              .catch((caught) => setError(caught instanceof Error ? caught.message : text('admin.couldNotLoad')))
              .finally(() => setBusy(false));
          }}
        >
          {text('admin.purgeDerived')}
        </Button>
        {notice ? <Text>{text(notice)}</Text> : null}
      </Stack>
    </Stack>
  );
};
