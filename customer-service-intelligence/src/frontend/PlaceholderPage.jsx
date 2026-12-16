import React from 'react';
import { Button, Heading, Stack, Text } from '@forge/react';
import { useAppNavigation } from './navigation';
import { useText } from './text';

export const PlaceholderPage = ({ title, description }) => {
  const { navigate } = useAppNavigation();
  const { text } = useText();

  return (
    <Stack space="space.200" alignInline="start">
      <Heading size="large" as="h1">
        {title}
      </Heading>
      <Text color="color.text.subtle">{description}</Text>
      <Button appearance="default" onClick={() => navigate('/service-workspace')}>
        {text('placeholder.back')}
      </Button>
    </Stack>
  );
};
