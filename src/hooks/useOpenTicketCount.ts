import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

/**
 * Number of tickets with status "open", shown to admins as a badge on "Support".
 * New-ticket alerts themselves go to the notification inbox (see useNotifications).
 * Polls once a minute while the tab is visible and right away when the tab comes back.
 */

const POLL_MS = 60_000;

export function useOpenTicketCount(enabled: boolean) {
  const [openCount, setOpenCount] = useState(0);

  const check = useCallback(async () => {
    if (!enabled) return;
    const { count } = await supabase.from('tickets').select('id', { count: 'exact', head: true }).eq('status', 'open');
    if (typeof count === 'number') setOpenCount(count);
  }, [enabled]);

  useEffect(() => {
    if (!enabled) {
      setOpenCount(0);
      return;
    }
    check();
    const timer = window.setInterval(() => { if (!document.hidden) check(); }, POLL_MS);
    const onVisible = () => { if (!document.hidden) check(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, check]);

  return openCount;
}
