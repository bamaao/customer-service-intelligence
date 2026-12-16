import React from 'react';
import ForgeReconciler, {
  Box,
  I18nProvider,
  Inline,
  Pressable,
  Spinner,
  Stack,
  Text,
  useProductContext,
  useTranslation,
  xcss,
} from '@forge/react';
import { useText } from './text';
import { NavigationProvider, StaticNavigation, useAppNavigation } from './navigation';
import { PlaceholderPage } from './PlaceholderPage';
import { ServiceWorkspace } from './ServiceWorkspace';
import { Customer360 } from './Customer360';
import { AgentWorkspace } from './AgentWorkspace';
import { ManagementReport } from './ManagementReport';
import { IncidentIntelligence } from './IncidentIntelligence';
import { KnowledgeIntelligence } from './KnowledgeIntelligence';
import { PageRelationship } from './PageRelationship';
import { ProblemResolution } from './ProblemResolution';
import { TicketIntelligence } from './TicketIntelligence';

const NAV_ITEMS = [
  { path: '/service-workspace', titleKey: 'nav.serviceWorkspace' },
  {
    path: '/customer-360',
    titleKey: 'nav.customer360',
    descriptionKey: 'nav.customer360Description',
  },
  {
    path: '/ticket-intelligence',
    titleKey: 'nav.ticketIntelligence',
    descriptionKey: 'nav.ticketIntelligenceDescription',
  },
  {
    path: '/problem-resolution',
    titleKey: 'nav.problemResolution',
    descriptionKey: 'nav.problemResolutionDescription',
  },
  {
    path: '/incident-intelligence',
    titleKey: 'nav.incidentIntelligence',
    descriptionKey: 'nav.incidentIntelligenceDescription',
  },
  {
    path: '/knowledge-base',
    titleKey: 'nav.knowledgeIntelligence',
    descriptionKey: 'nav.knowledgeIntelligenceDescription',
  },
  { path: '/page-relationship', titleKey: 'nav.pageRelationships' },
  {
    path: '/analytics-reports',
    titleKey: 'nav.analytics',
    descriptionKey: 'nav.analyticsDescription',
  },
  {
    path: '/agent-workspace',
    titleKey: 'nav.agentWorkspace',
    descriptionKey: 'nav.agentWorkspaceDescription',
  },
];

const shellStyles = xcss({
  minHeight: '100%',
});

const sidebarStyles = xcss({
  width: '240px',
  minWidth: '240px',
  padding: 'space.300',
  borderRightColor: 'color.border',
  borderRightStyle: 'solid',
  borderRightWidth: 'border.width',
});

const contentStyles = xcss({
  flexGrow: 1,
  padding: 'space.300',
  minWidth: '0px',
});

const navItemStyles = xcss({
  width: '100%',
  borderRadius: 'radius.small',
  ':hover': {
    backgroundColor: 'color.background.neutral.subtle.hovered',
  },
});

const navItemSelectedStyles = xcss({
  width: '100%',
  borderRadius: 'radius.small',
  backgroundColor: 'color.background.selected',
  ':hover': {
    backgroundColor: 'color.background.selected.hovered',
  },
});

const currentPath = (pathname) => {
  if (!pathname || pathname === '/') {
    return '/service-workspace';
  }
  return pathname;
};

const Sidebar = () => {
  const { navigate, pathname } = useAppNavigation();
  const { text } = useText();
  const selectedPath = currentPath(pathname);

  return (
    <Box xcss={sidebarStyles}>
      <Stack space="space.050">
        {NAV_ITEMS.map((item) => {
          const isSelected =
            selectedPath === item.path || selectedPath.startsWith(`${item.path}/`);
          return (
            <Pressable
              key={item.path}
              padding="space.100"
              xcss={isSelected ? navItemSelectedStyles : navItemStyles}
              onClick={() => navigate(item.path)}
            >
              <Text
                weight={isSelected ? 'semibold' : 'regular'}
                color={isSelected ? 'color.text.selected' : 'color.text'}
              >
                {text(item.titleKey)}
              </Text>
            </Pressable>
          );
        })}
      </Stack>
    </Box>
  );
};

const Page = () => {
  const { pathname } = useAppNavigation();
  const { text } = useText();
  const path = currentPath(pathname);

  if (path === '/service-workspace') {
    return <ServiceWorkspace />;
  }

  const ticketMatch = path.match(/^\/ticket-intelligence(?:\/([^/]+))?$/);
  if (ticketMatch) {
    const ticketKey = ticketMatch[1] ? decodeURIComponent(ticketMatch[1]) : 'JSM-1024';
    return <TicketIntelligence ticketKey={ticketKey} />;
  }

  const problemMatch = path.match(/^\/problem-resolution(?:\/([^/]+))?$/);
  if (problemMatch) {
    const problemId = problemMatch[1] ? decodeURIComponent(problemMatch[1]) : 'PRB-00128';
    return <ProblemResolution problemId={problemId} />;
  }

  const customerMatch = path.match(/^\/customer-360(?:\/([^/]+))?$/);
  if (customerMatch) {
    const customerId = customerMatch[1] ? decodeURIComponent(customerMatch[1]) : 'acme';
    return <Customer360 customerId={customerId} />;
  }

  if (path === '/analytics-reports') {
    return <ManagementReport />;
  }

  if (path === '/agent-workspace') {
    return <AgentWorkspace />;
  }

  if (path === '/incident-intelligence') {
    return <IncidentIntelligence />;
  }

  if (path === '/knowledge-base') {
    return <KnowledgeIntelligence />;
  }

  if (path === '/page-relationship') {
    return <PageRelationship />;
  }

  const item = NAV_ITEMS.find((entry) => entry.path === path);
  if (!item) {
    return (
      <PlaceholderPage
        title={text('common.pageNotFound')}
        description={text('common.chooseSection')}
      />
    );
  }

  return (
    <PlaceholderPage
      title={text(item.titleKey)}
      description={item.descriptionKey ? text(item.descriptionKey) : ''}
    />
  );
};

const Shell = () => (
  <Box xcss={shellStyles}>
    <Inline space="space.0" alignBlock="stretch">
      <Sidebar />
      <Box xcss={contentStyles}>
        <Page />
      </Box>
    </Inline>
  </Box>
);

const App = () => {
  const { ready } = useTranslation();
  const context = useProductContext();
  if (!ready || !context) {
    return <Spinner size="large" label="Loading" />;
  }
  if (context.extension?.type === 'jira:issuePanel') {
    const ticketKey = context.extension.issue?.key;
    return (
      <StaticNavigation pathname={`/ticket-intelligence/${ticketKey ?? ''}`}>
        <TicketIntelligence ticketKey={ticketKey} />
      </StaticNavigation>
    );
  }
  return (
    <NavigationProvider>
      <Shell />
    </NavigationProvider>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </React.StrictMode>
);
