import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';

/**
 * Notifications for projects someone else shared with the current user:
 *  - unseen: shares created since the user last opened the Selections page, shown as a badge
 *  - newShares: shares created since the user was last notified, shown as a toast
 *
 * Polls once a minute while the tab is visible and right away when the tab comes back,
 * like useAdminTicketAlerts. Both "last notified" and "last seen" are remembered per user
 * in localStorage as a share's created_at (server time), so a reload does not repeat alerts.
 * On a device's first run, shares that already exist are not announced.
 */

export interface ShareAlert {
  id: string;
  project_id: string;
  project_name: string;
  owner_name: string;
  permission: 'view' | 'edit';
  created_at: string;
}

const POLL_MS = 60_000;
// Baseline for a user with no shares yet: their first share must still be announced.
const NO_SHARES_YET = '1970-01-01T00:00:00Z';
const notifiedKey = (userId: string) => `enea.shareAlerts.lastNotified.${userId}`;
const seenKey = (userId: string) => `enea.shareAlerts.lastSeen.${userId}`;

function readKey(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeKey(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode etc.: alerts may repeat after a reload, nothing else breaks */
  }
}

export function useProjectShareAlerts(userId: string | null | undefined, onNewShares?: () => void) {
  const [unseen, setUnseen] = useState<ShareAlert[]>([]);
  const [newShares, setNewShares] = useState<ShareAlert[]>([]);
  const lastNotified = useRef<string | null>(null);
  const lastSeen = useRef<string | null>(null);
  const newest = useRef<string | null>(null);
  const onNewRef = useRef(onNewShares);
  onNewRef.current = onNewShares;

  const check = useCallback(async () => {
    if (!userId) return;
    // Separate queries instead of a join: joining project_shares with projects
    // trips RLS recursion (see the 20260605 project sharing migration).
    const { data } = await supabase
      .from('project_shares')
      .select('id, project_id, owner_id, permission, created_at')
      .eq('shared_with_user_id', userId)
      .order('created_at', { ascending: false })
      .limit(20);
    const rows = (data || []) as { id: string; project_id: string; owner_id: string; permission: 'view' | 'edit'; created_at: string }[];
    const newestNow = rows[0]?.created_at ?? null;

    if (lastNotified.current === null || lastSeen.current === null) {
      // First run on this device: existing shares count as already notified and seen.
      const baseline = newestNow ?? NO_SHARES_YET;
      lastNotified.current = readKey(notifiedKey(userId)) ?? baseline;
      lastSeen.current = readKey(seenKey(userId)) ?? baseline;
      writeKey(notifiedKey(userId), lastNotified.current);
      writeKey(seenKey(userId), lastSeen.current);
    }
    newest.current = newestNow;

    const unseenRows = rows.filter(r => r.created_at > lastSeen.current!);
    const freshRows = rows.filter(r => r.created_at > lastNotified.current!);
    if (!unseenRows.length && !freshRows.length) {
      setUnseen([]);
      return;
    }

    const needed = [...unseenRows, ...freshRows];
    const projectIds = [...new Set(needed.map(r => r.project_id))];
    const ownerIds = [...new Set(needed.map(r => r.owner_id))];
    const [{ data: projects }, { data: owners }] = await Promise.all([
      supabase.from('projects').select('id, name').in('id', projectIds),
      supabase.from('user_profiles').select('id, email, full_name').in('id', ownerIds),
    ]);
    const toAlert = (r: typeof rows[number]): ShareAlert => {
      const owner = (owners as { id: string; email: string; full_name: string | null }[] | null)?.find(o => o.id === r.owner_id);
      return {
        id: r.id,
        project_id: r.project_id,
        project_name: (projects as { id: string; name: string }[] | null)?.find(p => p.id === r.project_id)?.name || 'a project',
        owner_name: owner?.full_name || owner?.email || 'Someone',
        permission: r.permission,
        created_at: r.created_at,
      };
    };

    setUnseen(unseenRows.map(toAlert));
    if (freshRows.length) {
      const fresh = freshRows.map(toAlert);
      setNewShares(prev => [...fresh.filter(s => !prev.some(p => p.id === s.id)), ...prev]);
      lastNotified.current = freshRows[0].created_at;
      writeKey(notifiedKey(userId), lastNotified.current);
      // Let the Selections context reload, so the project shows up under "Shared with me".
      onNewRef.current?.();
    }
  }, [userId]);

  useEffect(() => {
    lastNotified.current = null;
    lastSeen.current = null;
    newest.current = null;
    setUnseen([]);
    setNewShares([]);
    if (!userId) return;
    check();
    const timer = window.setInterval(() => { if (!document.hidden) check(); }, POLL_MS);
    const onVisible = () => { if (!document.hidden) check(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId, check]);

  /** The user opened the Selections page: clear the badge. */
  const markSeen = useCallback(() => {
    if (!userId || !newest.current) return;
    if (lastSeen.current && lastSeen.current >= newest.current) return;
    lastSeen.current = newest.current;
    writeKey(seenKey(userId), newest.current);
    setUnseen([]);
  }, [userId]);

  const dismiss = useCallback((id?: string) => {
    setNewShares(prev => (id ? prev.filter(s => s.id !== id) : []));
  }, []);

  return { unseen, newShares, markSeen, dismiss, refresh: check };
}
