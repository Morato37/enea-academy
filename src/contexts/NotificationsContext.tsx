import React, { createContext, useCallback, useContext } from 'react';
import { useAuth } from './AuthContext';
import { useSelections } from './SelectionsContext';
import { AppNotification, useNotifications } from '../hooks/useNotifications';

type NotificationsValue = ReturnType<typeof useNotifications>;

const NotificationsContext = createContext<NotificationsValue | null>(null);

/** One inbox for the whole app, shared by the bell in the header and the Inbox page. */
export const NotificationsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const { refreshProjects } = useSelections();

  // A project was shared with the user: reload projects so it shows up under "Shared with me".
  const onNew = useCallback((fresh: AppNotification[]) => {
    if (fresh.some(n => n.type === 'project_share')) refreshProjects();
  }, [refreshProjects]);

  const value = useNotifications(user?.id, onNew);
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
};

export function useNotificationsContext(): NotificationsValue {
  const ctx = useContext(NotificationsContext);
  if (!ctx) throw new Error('useNotificationsContext must be used inside NotificationsProvider');
  return ctx;
}
