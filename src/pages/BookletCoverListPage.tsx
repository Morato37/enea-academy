import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, Copy, Loader2, Plus, Trash2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { COVER_DEFAULTS } from '../lib/bookletCover/cover';

interface CoverSummary {
  id: string;
  title: string;
  document_type: string;
  date_text: string;
  location: string;
  image_url: string | null;
  updated_at: string;
}

const COPY_COLUMNS = 'title, document_type, date_text, location, language, image_id, image_path, image_url, shade';

export const BookletCoverListPage: React.FC = () => {
  const navigate = useNavigate();
  const [covers, setCovers] = useState<CoverSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadCovers = useCallback(async () => {
    setLoading(true);
    const { data, error: loadError } = await supabase
      .from('booklet_covers')
      .select('id, title, document_type, date_text, location, image_url, updated_at')
      .order('updated_at', { ascending: false });
    if (loadError) setError(loadError.message);
    setCovers((data || []) as CoverSummary[]);
    setLoading(false);
  }, []);

  useEffect(() => { loadCovers(); }, [loadCovers]);

  const handleCreate = async () => {
    setCreating(true);
    const d = COVER_DEFAULTS.de;
    const { data, error: createError } = await supabase
      .from('booklet_covers')
      .insert({ title: d.title, document_type: d.documentType, location: d.location, language: 'de' })
      .select('id')
      .single();
    setCreating(false);
    if (createError || !data) { setError(createError?.message ?? 'Could not create the cover.'); return; }
    navigate(`/booklet-cover/${data.id}`);
  };

  const handleDuplicate = async (id: string) => {
    setBusyId(id);
    const { data: cover } = await supabase.from('booklet_covers').select(COPY_COLUMNS).eq('id', id).single();
    if (cover) await supabase.from('booklet_covers').insert({ ...cover, title: `${cover.title} (Copy)` });
    await loadCovers();
    setBusyId(null);
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Delete this booklet cover?')) return;
    setBusyId(id);
    await supabase.from('booklet_covers').delete().eq('id', id);
    setCovers(prev => prev.filter(c => c.id !== id));
    setBusyId(null);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-800 flex items-center gap-2">
          <BookOpen className="w-6 h-6 text-cyan-600" />
          Booklet Cover
        </h1>
        <button
          onClick={handleCreate}
          disabled={creating}
          className="flex items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-700 disabled:opacity-50"
        >
          {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
          New
        </button>
      </div>

      {error && <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {loading ? (
        <div className="flex items-center justify-center py-20 text-gray-400">
          <Loader2 className="w-6 h-6 animate-spin" />
        </div>
      ) : covers.length === 0 ? (
        <div className="text-center py-20 text-gray-400">
          <BookOpen className="w-12 h-12 mx-auto mb-4 opacity-40" />
          <p>No booklet covers yet. Click "New" to create one.</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {covers.map(cover => (
            <div
              key={cover.id}
              className="group overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm hover:shadow-md transition-shadow cursor-pointer"
              onClick={() => navigate(`/booklet-cover/${cover.id}`)}
            >
              <div className="relative aspect-[297/210] bg-[#404041]">
                {cover.image_url && (
                  <img src={cover.image_url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                )}
                <div className="absolute right-3 top-[62%] text-right text-white drop-shadow">
                  <p className="text-base font-light leading-tight">{cover.title}</p>
                  <p className="text-[10px] font-light">{[cover.document_type, cover.date_text].filter(Boolean).join(' - ')}</p>
                </div>
              </div>
              <div className="flex items-start justify-between p-3">
                <div className="min-w-0">
                  <h3 className="truncate font-semibold text-gray-800">{cover.title || 'Untitled'}</h3>
                  <p className="text-xs text-gray-400 mt-0.5">{new Date(cover.updated_at).toLocaleDateString('de-CH')}</p>
                </div>
                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button
                    onClick={e => { e.stopPropagation(); handleDuplicate(cover.id); }}
                    disabled={busyId === cover.id}
                    className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-cyan-600"
                    title="Duplicate"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                  <button
                    onClick={e => { e.stopPropagation(); handleDelete(cover.id); }}
                    disabled={busyId === cover.id}
                    className="p-1.5 rounded-lg hover:bg-red-50 text-gray-400 hover:text-red-500"
                    title="Delete"
                  >
                    {busyId === cover.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
