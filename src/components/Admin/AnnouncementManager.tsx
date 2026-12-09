import React, { useEffect, useState } from 'react';
import { Loader2, Megaphone, Send, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';

interface Announcement {
  id: string;
  title: string;
  body: string;
  link: string | null;
  created_at: string;
  created_by: string | null;
  author?: string;
}

/**
 * Admin tool: send news to every user. Saving an announcement makes the database put a
 * notification in each user's inbox; deleting it removes those notifications again.
 */
export const AnnouncementManager: React.FC = () => {
  const [list, setList] = useState<Announcement[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [link, setLink] = useState('');
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [userCount, setUserCount] = useState<number | null>(null);

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('announcements')
      .select('id, title, body, link, created_at, created_by')
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) {
      setMessage({ kind: 'error', text: `Could not load news: ${error.message}` });
      setLoading(false);
      return;
    }
    const rows = (data || []) as Announcement[];
    const authorIds = [...new Set(rows.map(r => r.created_by).filter(Boolean))] as string[];
    if (authorIds.length) {
      const { data: profiles } = await supabase.from('user_profiles').select('id, email, full_name').in('id', authorIds);
      const names = new Map((profiles || []).map((p: { id: string; email: string; full_name: string | null }) => [p.id, p.full_name || p.email]));
      rows.forEach(r => { r.author = r.created_by ? names.get(r.created_by) : undefined; });
    }
    setList(rows);
    setLoading(false);
  };

  useEffect(() => {
    load();
    supabase.from('user_profiles').select('id', { count: 'exact', head: true })
      .then(({ count }) => setUserCount(typeof count === 'number' ? count : null));
  }, []);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const recipients = userCount != null ? `all ${userCount} users` : 'all users';
    if (!window.confirm(`Send "${title.trim()}" to ${recipients}?`)) return;
    setSending(true);
    setMessage(null);
    const { error } = await supabase.from('announcements').insert({
      title: title.trim(),
      body: body.trim(),
      link: link.trim() || null,
    });
    setSending(false);
    if (error) {
      setMessage({ kind: 'error', text: `Sending failed: ${error.message}` });
      return;
    }
    setTitle('');
    setBody('');
    setLink('');
    setMessage({ kind: 'ok', text: `Sent to ${recipients}.` });
    load();
  };

  const remove = async (a: Announcement) => {
    if (!window.confirm(`Delete "${a.title}"? It disappears from every user's inbox.`)) return;
    const { error } = await supabase.from('announcements').delete().eq('id', a.id);
    if (error) {
      setMessage({ kind: 'error', text: `Delete failed: ${error.message}` });
      return;
    }
    setList(prev => prev.filter(x => x.id !== a.id));
  };

  const inputClass = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-cyan-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/30';

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <form onSubmit={send} className="space-y-4 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2 text-lg font-semibold text-gray-900">
          <Megaphone className="h-5 w-5 text-orange-500" />
          New announcement
        </div>
        <p className="text-sm text-gray-500">
          Lands in the inbox of every user{userCount != null ? ` (${userCount})` : ''} and shows on their bell.
        </p>
        <div>
          <label className="mb-1 block text-sm font-medium text-gray-700" htmlFor="news-title">Title</label>
          <input id="news-title" className={inputClass} value={title} onChange={e => setTitle(e.target.value)} maxLength={140} required
            placeholder="e.g. New plants added to the catalog" />
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium text-gray-700" htmlFor="news-body">Message</label>
          <textarea id="news-body" className={`${inputClass} min-h-[8rem]`} value={body} onChange={e => setBody(e.target.value)} maxLength={2000}
            placeholder="What's new?" />
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium text-gray-700" htmlFor="news-link">Link (optional)</label>
          <input id="news-link" className={inputClass} value={link} onChange={e => setLink(e.target.value)}
            placeholder="/plants or https://…" />
          <p className="mt-1 text-xs text-gray-400">A page of the app (starting with /) or a web address.</p>
        </div>
        {message && (
          <div className={`rounded-lg px-3 py-2 text-sm ${message.kind === 'ok' ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>
            {message.text}
          </div>
        )}
        <button
          type="submit"
          disabled={sending || !title.trim()}
          className="flex items-center gap-2 rounded-lg bg-orange-500 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-orange-600 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          Send to all users
        </button>
      </form>

      <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="border-b border-gray-100 px-6 py-4 text-lg font-semibold text-gray-900">Sent news</div>
        {loading ? (
          <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-cyan-600" /></div>
        ) : list.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-gray-500">No news sent yet</div>
        ) : (
          <ul className="divide-y divide-gray-100">
            {list.map(a => (
              <li key={a.id} className="flex items-start gap-3 px-6 py-4">
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-gray-900">{a.title}</div>
                  {a.body && <div className="mt-1 whitespace-pre-line text-sm text-gray-600">{a.body}</div>}
                  {a.link && <div className="mt-1 truncate text-xs text-cyan-700">{a.link}</div>}
                  <div className="mt-1.5 text-xs text-gray-400">
                    {new Date(a.created_at).toLocaleString()}{a.author ? ` · ${a.author}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => remove(a)}
                  className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600"
                  title="Delete for everyone"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};
