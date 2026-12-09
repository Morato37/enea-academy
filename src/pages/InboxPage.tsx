import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, Circle, ExternalLink, Inbox, Loader2, Megaphone, Trash2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useNotificationsContext } from '../contexts/NotificationsContext';
import type { AppNotification } from '../hooks/useNotifications';
import { NotificationIcon, isInternalLink, notificationCategory, timeAgo } from '../components/Notifications/notificationUi';

type Filter = 'all' | 'unread' | 'Tickets' | 'Projects' | 'News';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'unread', label: 'Unread' },
  { key: 'Tickets', label: 'Tickets' },
  { key: 'Projects', label: 'Projects' },
  { key: 'News', label: 'News' },
];

export const InboxPage: React.FC = () => {
  const { isAdmin } = useAuth();
  const { items, unreadCount, loading, markRead, markUnread, markAllRead, remove, clearRead } = useNotificationsContext();
  const [filter, setFilter] = useState<Filter>('all');
  const navigate = useNavigate();

  const shown = useMemo(() => items.filter(n => {
    if (filter === 'all') return true;
    if (filter === 'unread') return !n.read_at;
    return notificationCategory(n.type) === filter;
  }), [items, filter]);

  const hasRead = items.some(n => n.read_at);

  const open = (n: AppNotification) => {
    markRead(n.id);
    if (!n.link) return;
    if (isInternalLink(n.link)) navigate(n.link);
    else window.open(n.link, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-3 text-3xl font-bold text-gray-900">
              <Bell className="h-7 w-7 text-cyan-600" />
              Inbox
            </h1>
            <p className="mt-1 text-gray-600">
              {unreadCount > 0 ? `${unreadCount} unread notification${unreadCount === 1 ? '' : 's'}` : 'You are all caught up'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <Link
                to="/admin?tab=news"
                className="flex items-center gap-2 rounded-lg bg-orange-500 px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-orange-600"
              >
                <Megaphone className="h-4 w-4" />
                Send news
              </Link>
            )}
            <button
              type="button"
              onClick={() => markAllRead()}
              disabled={unreadCount === 0}
              className="flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <CheckCheck className="h-4 w-4" />
              Mark all read
            </button>
            <button
              type="button"
              onClick={() => { if (window.confirm('Delete all read notifications?')) clearRead(); }}
              disabled={!hasRead}
              className="flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" />
              Clear read
            </button>
          </div>
        </div>

        <div className="mb-4 flex flex-wrap gap-2">
          {FILTERS.map(f => {
            const count = f.key === 'unread' ? unreadCount : null;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                className={`rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${
                  filter === f.key ? 'bg-cyan-600 text-white' : 'bg-white text-gray-600 ring-1 ring-gray-200 hover:bg-gray-100'
                }`}
              >
                {f.label}
                {count ? <span className="ml-1.5 opacity-80">{count}</span> : null}
              </button>
            );
          })}
        </div>

        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
          {loading && items.length === 0 ? (
            <div className="flex justify-center py-16">
              <Loader2 className="h-6 w-6 animate-spin text-cyan-600" />
            </div>
          ) : shown.length === 0 ? (
            <div className="flex flex-col items-center px-6 py-16 text-center text-gray-500">
              <Inbox className="mb-3 h-10 w-10 text-gray-300" />
              {filter === 'all' ? 'No notifications yet' : 'Nothing here'}
            </div>
          ) : (
            <ul className="divide-y divide-gray-100">
              {shown.map(n => (
                <li key={n.id} className={`group flex items-start gap-3 px-4 py-4 sm:px-5 ${n.read_at ? '' : 'bg-cyan-50/40'}`}>
                  <NotificationIcon type={n.type} />
                  <button type="button" onClick={() => open(n)} className="min-w-0 flex-1 text-left">
                    <span className="flex items-center gap-2">
                      {!n.read_at && <span className="h-2 w-2 shrink-0 rounded-full bg-cyan-600" aria-label="Unread" />}
                      <span className={`text-sm ${n.read_at ? 'text-gray-800' : 'font-semibold text-gray-900'}`}>{n.title}</span>
                    </span>
                    {n.body && <span className="mt-1 block whitespace-pre-line text-sm text-gray-600">{n.body}</span>}
                    <span className="mt-1.5 flex items-center gap-2 text-xs text-gray-400">
                      <span title={new Date(n.created_at).toLocaleString()}>{timeAgo(n.created_at)}</span>
                      <span>·</span>
                      <span>{notificationCategory(n.type)}</span>
                      {n.link && (
                        <>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1 font-medium text-cyan-700">
                            Open {!isInternalLink(n.link) && <ExternalLink className="h-3 w-3" />}
                          </span>
                        </>
                      )}
                    </span>
                  </button>
                  <div className="flex shrink-0 items-center gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => (n.read_at ? markUnread(n.id) : markRead(n.id))}
                      className="rounded p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                      title={n.read_at ? 'Mark as unread' : 'Mark as read'}
                    >
                      {n.read_at ? <Circle className="h-4 w-4" /> : <CheckCheck className="h-4 w-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(n.id)}
                      className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600"
                      title="Delete"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
