import { useTranslation } from '@forge/react';

const fill = (template, values) =>
  Object.entries(values).reduce(
    (result, [name, value]) => result.replaceAll(`{${name}}`, String(value ?? '')),
    template
  );

export const useText = () => {
  const { ready, t } = useTranslation();
  const text = (key, values) => {
    if (key == null || key === '') {
      return '';
    }
    const template = t(String(key));
    return values ? fill(template, values) : template;
  };
  return { ready, text };
};
