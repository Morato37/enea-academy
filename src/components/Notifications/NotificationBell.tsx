import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, Inbox } from 'lucide-react';
import { useNotificationsContext } from '../../contexts/NotificationsContext';
import type { AppNotification } from '../../hooks/useNotifications';
import { NotificationIcon, isInternalLink, timeAgo } from './notificationUi';

const PREVIEW = 8;

export const NotificationBell: React.FC = () => {
  const { items, unreadCount, markRead, markAllRead } = useNotificationsContext();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const openNotification = (n: AppNotification) => {
    markRead(n.id);
    setOpen(false);
    if (!n.link) {
      navigate('/inbox');
    } else if (isInternalLink(n.link)) {
      navigate(n.link);
    } else {
      window.open(n.link, '_blank', 'noopener,noreferrer');
    }
  };

  const badge = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className={`relative flex items-center transition-colors ${open ? 'text-cyan-600' : 'text-gray-600 hover:text-cyan-600'}`}
        title="Notifications"
        aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : 'Notifications'}
        aria-expanded={open}
      >
        <Bell className="h-6 w-6" />
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-2 flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-red-500 px-1 text-[11px] font-bold leading-none text-white ring-2 ring-white">
            {badge}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full z-[1200] mt-3 w-[22rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xl ring-1 ring-black/5">
          <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
            <div className="text-sm font-semibold text-gray-900">
              Notifications
              {unreadCount > 0 && <span className="ml-2 text-xs font-medium text-gray-500">{unreadCount} unread</span>}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => markAllRead()}
                className="flex items-center gap-1 text-xs font-medium text-cyan-700 hover:text-cyan-900"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-[26rem] overflow-y-auto">
            {items.length === 0 ? (
              <div className="flex flex-col items-center px-6 py-10 text-center text-sm text-gray-500">
                <Inbox className="mb-2 h-8 w-8 text-gray-300" />
                No notifications yet
              </div>
            ) : (
              <ul className="divide-y divide-gray-100">
                {items.slice(0, PREVIEW).map(n => (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => openNotification(n)}
                      className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-gray-50 ${n.read_at ? '' : 'bg-cyan-50/40'}`}
                    >
                      <NotificationIcon type={n.type} />
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-sm ${n.read_at ? 'text-gray-700' : 'font-semibold text-gray-900'}`}>
                          {n.title}
                        </span>
                        {n.body && <span className="mt-0.5 line-clamp-2 block text-xs text-gray-500">{n.body}</span>}
                        <span className="mt-1 block text-[11px] text-gray-400">{timeAgo(n.created_at)}</span>
                      </span>
                      {!n.read_at && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-cyan-600" aria-label="Unread" />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <Link
            to="/inbox"
            onClick={() => setOpen(false)}
            className="block border-t border-gray-100 px-4 py-2.5 text-center text-sm font-semibold text-cyan-700 hover:bg-gray-50 hover:text-cyan-900"
          >
            Open inbox
          </Link>
        </div>
      )}
    </div>
  );
};
