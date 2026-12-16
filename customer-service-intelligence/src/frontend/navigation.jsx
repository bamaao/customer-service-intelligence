import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { view } from '@forge/bridge';
import { SectionMessage, Spinner, Text } from '@forge/react';
import { useText } from './text';

const NavigationContext = createContext(null);

const readLocation = (update) => {
  if (!update) {
    return null;
  }
  if (typeof update.pathname === 'string') {
    return update;
  }
  if (update.location && typeof update.location.pathname === 'string') {
    return update.location;
  }
  return null;
};

export const NavigationProvider = ({ children }) => {
  const { text } = useText();
  const [history, setHistory] = useState(null);
  const [location, setLocation] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let unlisten;
    let active = true;

    view
      .createHistory()
      .then((nextHistory) => {
        if (!active) {
          return;
        }
        setHistory(nextHistory);
        const initial = readLocation(nextHistory.location);
        if (initial) {
          setLocation(initial);
        }
        unlisten = nextHistory.listen((update) => {
          const next = readLocation(update) || readLocation(nextHistory.location);
          if (next) {
            setLocation(next);
          }
        });
      })
      .catch((caught) => {
        if (active) {
          setError(caught instanceof Error ? caught.message : text('nav.couldNotOpen'));
        }
      });

    return () => {
      active = false;
      if (typeof unlisten === 'function') {
        unlisten();
      }
    };
  }, []);

  const navigate = useCallback(
    (to) => {
      if (history) {
        history.push(to);
      }
    },
    [history]
  );

  if (error) {
    return (
      <SectionMessage appearance="error" title={text('nav.unavailable')}>
        <Text>{error}</Text>
      </SectionMessage>
    );
  }

  if (!location) {
    return <Spinner size="large" label={text('nav.opening')} />;
  }

  return (
    <NavigationContext.Provider value={{ pathname: location.pathname, navigate }}>
      {children}
    </NavigationContext.Provider>
  );
};

export const StaticNavigation = ({ pathname = '/', children }) => (
  <NavigationContext.Provider value={{ pathname, navigate: () => {} }}>{children}</NavigationContext.Provider>
);

export const useAppNavigation = () => {
  const context = useContext(NavigationContext);
  if (!context) {
    throw new Error('useAppNavigation must be used within NavigationProvider');
  }
  return context;
};
