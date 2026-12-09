import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';

/**
 * The current user's notification inbox (table `notifications`, written by database triggers:
 * new tickets and ticket comments for admins, ticket replies and status changes for the author,
 * shared projects, and news an admin sends to everyone).
 *
 * Updates through Supabase Realtime when it is available, and polls once a minute while the tab
 * is visible as a fallback (and right away when the tab comes back).
 */

export type NotificationType =
  | 'ticket_new'
  | 'ticket_comment'
  | 'ticket_status'
  | 'project_share'
  | 'announcement';

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

const POLL_MS = 60_000;
const LIMIT = 100;
const COLUMNS = 'id, type, title, body, link, read_at, created_at';

export function useNotifications(userId: string | null | undefined, onNew?: (fresh: AppNotification[]) => void) {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const known = useRef<Set<string> | null>(null);
  const onNewRef = useRef(onNew);
  onNewRef.current = onNew;

  const load = useCallback(async () => {
    if (!userId) return;
    const [{ data, error }, { count }] = await Promise.all([
      supabase.from('notifications').select(COLUMNS).eq('user_id', userId)
        .order('created_at', { ascending: false }).limit(LIMIT),
      supabase.from('notifications').select('id', { count: 'exact', head: true })
        .eq('user_id', userId).is('read_at', null),
    ]);
    setLoading(false);
    if (error) return; // table missing (migration not applied yet) or offline: keep what we have
    const rows = (data || []) as AppNotification[];
    setItems(rows);
    setUnreadCount(typeof count === 'number' ? count : rows.filter(r => !r.read_at).length);

    if (known.current) {
      const fresh = rows.filter(r => !known.current!.has(r.id));
      if (fresh.length) onNewRef.current?.(fresh);
    }
    known.current = new Set(rows.map(r => r.id));
  }, [userId]);

  useEffect(() => {
    setItems([]);
    setUnreadCount(0);
    setLoading(true);
    known.current = null;
    if (!userId) return;

    load();
    const timer = window.setInterval(() => { if (!document.hidden) load(); }, POLL_MS);
    const onVisible = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', onVisible);

    const channel = supabase
      .channel(`notifications:${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
        () => { load(); },
      )
      .subscribe();

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      supabase.removeChannel(channel);
    };
  }, [userId, load]);

  const markRead = useCallback(async (id: string) => {
    const target = items.find(n => n.id === id);
    if (!target || target.read_at) return;
    const now = new Date().toISOString();
    setItems(prev => prev.map(n => (n.id === id ? { ...n, read_at: now } : n)));
    setUnreadCount(c => Math.max(0, c - 1));
    await supabase.from('notifications').update({ read_at: now }).eq('id', id);
  }, [items]);

  const markUnread = useCallback(async (id: string) => {
    const target = items.find(n => n.id === id);
    if (!target || !target.read_at) return;
    setItems(prev => prev.map(n => (n.id === id ? { ...n, read_at: null } : n)));
    setUnreadCount(c => c + 1);
    await supabase.from('notifications').update({ read_at: null }).eq('id', id);
  }, [items]);

  const markAllRead = useCallback(async () => {
    if (!userId) return;
    const now = new Date().toISOString();
    setItems(prev => prev.map(n => (n.read_at ? n : { ...n, read_at: now })));
    setUnreadCount(0);
    await supabase.from('notifications').update({ read_at: now }).eq('user_id', userId).is('read_at', null);
  }, [userId]);

  const remove = useCallback(async (id: string) => {
    const target = items.find(n => n.id === id);
    setItems(prev => prev.filter(n => n.id !== id));
    if (target && !target.read_at) setUnreadCount(c => Math.max(0, c - 1));
    await supabase.from('notifications').delete().eq('id', id);
  }, [items]);

  const clearRead = useCallback(async () => {
    if (!userId) return;
    setItems(prev => prev.filter(n => !n.read_at));
    await supabase.from('notifications').delete().eq('user_id', userId).not('read_at', 'is', null);
  }, [userId]);

  return { items, unreadCount, loading, markRead, markUnread, markAllRead, remove, clearRead, refresh: load };
}
