import React from 'react';
import { Box, Heading, Icon, Inline, Pressable, Stack, Text, xcss } from '@forge/react';

import { useAppNavigation } from './navigation';
import { useText } from './text';

const panelStyles = xcss({
  width: '100%',
  backgroundColor: 'color.background.neutral.subtle',
  borderRadius: 'radius.medium',
  paddingBlock: 'space.400',
  paddingInline: 'space.300',
});

const nodeStyles = xcss({
  borderRadius: 'radius.small',
  padding: 'space.100',
  ':hover': {
    backgroundColor: 'color.background.neutral.subtle.hovered',
  },
});

const engineStyles = xcss({
  width: '100%',
  backgroundColor: 'color.background.success',
  borderColor: 'color.border.success',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'radius.medium',
  paddingBlock: 'space.200',
  paddingInline: 'space.200',
  ':hover': {
    backgroundColor: 'color.background.success.hovered',
  },
});

const outcomeStyles = xcss({
  flexGrow: 1,
  minWidth: '220px',
});

const centerStyles = xcss({
  width: '100%',
  textAlign: 'center',
});

const STEPS = [
  {
    titleKey: 'nav.serviceWorkspace',
    detailKey: 'relationship.entry',
    path: '/service-workspace',
  },
  {
    titleKey: 'nav.ticketIntelligence',
    detailKey: 'relationship.understand',
    path: '/ticket-intelligence',
  },
];

const OUTCOMES = [
  {
    titleKey: 'nav.customer360',
    detailKey: 'relationship.impact',
    path: '/customer-360',
  },
  {
    titleKey: 'nav.knowledgeIntelligence',
    detailKey: 'relationship.capture',
    path: '/knowledge-base',
  },
];

const FlowNode = ({ title, detail, onClick, emphasis }) => (
  <Pressable onClick={onClick} xcss={emphasis ? engineStyles : nodeStyles}>
    <Box xcss={centerStyles}>
      <Stack space="space.050" alignInline="center">
        <Heading size="small" as="h2">
          {title}
        </Heading>
        <Text size="small" align="center" color="color.text.subtle">
          {detail}
        </Text>
      </Stack>
    </Box>
  </Pressable>
);

const Arrow = () => {
  const { text } = useText();
  return <Icon glyph="arrow-down" label={text('relationship.next')} color="color.text.subtle" size="small" />;
};

export const PageRelationship = () => {
  const { navigate } = useAppNavigation();
  const { text } = useText();

  return (
    <Stack space="space.300" alignInline="start">
      <Stack space="space.100" alignInline="start">
        <Heading size="large" as="h1">
          {text('relationship.title')}
        </Heading>
        <Text color="color.text.subtle">
          {text('relationship.intro')}
        </Text>
      </Stack>
      <Box xcss={panelStyles}>
        <Stack space="space.200" alignInline="stretch">
          {STEPS.map((step) => (
            <Stack key={step.path} space="space.200" alignInline="center">
              <FlowNode
                title={text(step.titleKey)}
                detail={text(step.detailKey)}
                onClick={() => navigate(step.path)}
              />
              <Arrow />
            </Stack>
          ))}
          <FlowNode
            title={text('relationship.engineTitle')}
            detail={text('relationship.engine')}
            emphasis
            onClick={() => navigate('/problem-resolution')}
          />
          <Stack space="space.0" alignInline="center">
            <Arrow />
          </Stack>
          <Inline space="space.200" alignBlock="start" grow="fill" shouldWrap>
            {OUTCOMES.map((outcome) => (
              <Box key={outcome.path} xcss={outcomeStyles}>
                <Stack alignInline="center">
                  <FlowNode
                    title={text(outcome.titleKey)}
                    detail={text(outcome.detailKey)}
                    onClick={() => navigate(outcome.path)}
                  />
                </Stack>
              </Box>
            ))}
          </Inline>
        </Stack>
      </Box>
    </Stack>
  );
};
