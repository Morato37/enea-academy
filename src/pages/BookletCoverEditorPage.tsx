import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, Download, ImageOff, Loader2, Search } from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  COVER_DEFAULTS,
  drawCoverCanvas,
  exportCoverPdf,
  exportCoverPng,
  loadCoverAssets,
  type CoverAssets,
  type CoverData,
  type CoverLanguage,
} from '../lib/bookletCover/cover';
import { filterCoverImages, loadCoverImages, type CoverImage } from '../lib/bookletCover/coverImages';

const PREVIEW_PX_PER_MM = 4;
const PICKER_PAGE = 60;

interface CoverRow {
  title: string | null;
  document_type: string | null;
  date_text: string | null;
  location: string | null;
  language: string | null;
  shade: number | null;
  image_id: string | null;
  image_path: string | null;
  image_url: string | null;
}

/** The saved columns in a fixed order, so two payloads can be compared as JSON. */
function payloadOf(r: CoverRow) {
  return {
    title: r.title || '',
    document_type: r.document_type || '',
    date_text: r.date_text || '',
    location: r.location || '',
    language: r.language === 'en' ? 'en' : 'de',
    shade: r.shade ?? 0,
    image_id: r.image_id ?? null,
    image_path: r.image_path ?? null,
    image_url: r.image_url ?? null,
  };
}

interface SelectedImage {
  id: string | null;
  path: string | null;
  url: string | null;
}

export const BookletCoverEditorPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const assetsRef = useRef<{ url: string | null; assets: CoverAssets } | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Last saved values (JSON); null until the cover is loaded. */
  const savedRef = useRef<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [title, setTitle] = useState('');
  const [documentType, setDocumentType] = useState('');
  const [dateText, setDateText] = useState('');
  const [location, setLocation] = useState('');
  const [language, setLanguage] = useState<CoverLanguage>('de');
  const [shade, setShade] = useState(0);
  const [image, setImage] = useState<SelectedImage>({ id: null, path: null, url: null });
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [imageError, setImageError] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [exporting, setExporting] = useState<'pdf' | 'png' | null>(null);

  const [coverImages, setCoverImages] = useState<CoverImage[]>([]);
  const [imagesLoading, setImagesLoading] = useState(true);
  const [imagesError, setImagesError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PICKER_PAGE);

  const data: CoverData = useMemo(
    () => ({ title, documentType, dateText, location, language, imageUrl: image.url, shade }),
    [title, documentType, dateText, location, language, image.url, shade],
  );

  // --- load the cover and the picture list ---
  useEffect(() => {
    (async () => {
      const { data: row, error } = await supabase
        .from('booklet_covers')
        .select('title, document_type, date_text, location, language, image_id, image_path, image_url, shade')
        .eq('id', id)
        .maybeSingle();
      if (error || !row) { setNotFound(true); setLoading(false); return; }
      setTitle(row.title || '');
      setDocumentType(row.document_type || '');
      setDateText(row.date_text || '');
      setLocation(row.location || '');
      setLanguage(row.language === 'en' ? 'en' : 'de');
      setShade(row.shade ?? 0);
      setImage({ id: row.image_id, path: row.image_path, url: row.image_url });
      savedRef.current = JSON.stringify(payloadOf(row));
      setLoading(false);
    })();
  }, [id]);

  useEffect(() => {
    loadCoverImages()
      .then(list => setCoverImages(list))
      .catch((e: unknown) => setImagesError(e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e)))
      .finally(() => setImagesLoading(false));
  }, []);

  // --- autosave (only when something changed since the last save) ---
  useEffect(() => {
    if (savedRef.current === null || !id) return;
    const payload = payloadOf({
      title, document_type: documentType, date_text: dateText, location, language, shade,
      image_id: image.id, image_path: image.path, image_url: image.url,
    });
    const json = JSON.stringify(payload);
    if (json === savedRef.current) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    setSaveStatus('saving');
    saveTimerRef.current = setTimeout(async () => {
      const { error } = await supabase.from('booklet_covers')
        .update({ ...payload, updated_at: new Date().toISOString() })
        .eq('id', id);
      if (!error) savedRef.current = json;
      setSaveStatus(error ? 'error' : 'saved');
    }, 800);
    return () => { if (saveTimerRef.current) clearTimeout(saveTimerRef.current); };
  }, [id, title, documentType, dateText, location, language, shade, image]);

  // --- preview ---
  const render = useCallback(async (current: CoverData) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!assetsRef.current || assetsRef.current.url !== current.imageUrl) {
      setRendering(true);
      assetsRef.current?.assets.release();
      const assets = await loadCoverAssets(current.imageUrl);
      assetsRef.current = { url: current.imageUrl, assets };
      setImageError(assets.imageError);
      setRendering(false);
    }
    drawCoverCanvas(canvas, current, assetsRef.current.assets, PREVIEW_PX_PER_MM);
  }, []);

  useEffect(() => {
    if (!loading && !notFound) render(data);
  }, [data, loading, notFound, render]);

  useEffect(() => () => assetsRef.current?.assets.release(), []);

  // --- language switch: texts still at the old language's default follow the new language ---
  const switchLanguage = (next: CoverLanguage) => {
    if (next === language) return;
    const from = COVER_DEFAULTS[language];
    const to = COVER_DEFAULTS[next];
    if (title.trim() === from.title) setTitle(to.title);
    if (documentType.trim() === from.documentType) setDocumentType(to.documentType);
    if (location.trim() === from.location) setLocation(to.location);
    setLanguage(next);
  };

  const exportAs = async (kind: 'pdf' | 'png') => {
    setExporting(kind);
    try {
      const problem = kind === 'pdf' ? await exportCoverPdf(data) : await exportCoverPng(data);
      if (problem) setImageError(problem);
    } catch (e) {
      setImageError(e instanceof Error ? e.message : String(e));
    }
    setExporting(null);
  };

  const filtered = useMemo(() => filterCoverImages(coverImages, query), [coverImages, query]);
  useEffect(() => { setShown(PICKER_PAGE); }, [query]);

  if (loading) {
    return <div className="flex items-center justify-center py-20 text-gray-400"><Loader2 className="w-6 h-6 animate-spin" /></div>;
  }
  if (notFound) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center text-gray-500">
        <p>This booklet cover does not exist or belongs to someone else.</p>
        <button onClick={() => navigate('/booklet-cover')} className="mt-4 text-cyan-600 hover:underline">Back to the list</button>
      </div>
    );
  }

  const placeholders = COVER_DEFAULTS[language];
  const inputClass = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-cyan-500 focus:outline-none';

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      <div className="flex items-center justify-between mb-4">
        <button onClick={() => navigate('/booklet-cover')} className="flex items-center gap-2 text-sm text-gray-600 hover:text-cyan-600">
          <ArrowLeft className="w-4 h-4" /> Back
        </button>
        <span className={`text-xs ${saveStatus === 'error' ? 'text-red-500' : 'text-gray-400'}`}>
          {saveStatus === 'saving' ? 'Saving…' : saveStatus === 'saved' ? 'Saved' : saveStatus === 'error' ? 'Could not save' : ''}
        </span>
      </div>

      {/* Preview */}
      <div className="relative rounded-xl overflow-hidden border border-gray-200 bg-gray-50 mb-2">
        <canvas ref={canvasRef} className="w-full block" />
        {rendering && (
          <div className="absolute top-2 left-2 flex items-center gap-1 text-xs text-gray-600 bg-white/80 px-2 py-1 rounded">
            <Loader2 className="w-3 h-3 animate-spin" /> Loading picture …
          </div>
        )}
      </div>
      {imageError && (
        <p className="mb-4 text-xs text-red-600">The picture could not be loaded, the cover uses the grey background instead. ({imageError})</p>
      )}

      <div className="mb-6 flex flex-wrap items-center justify-end gap-2">
        <button
          onClick={() => exportAs('pdf')}
          disabled={!!exporting}
          className="flex items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-700 disabled:opacity-50"
        >
          {exporting === 'pdf' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
          PDF (A3)
        </button>
        <button
          onClick={() => exportAs('png')}
          disabled={!!exporting}
          className="flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          {exporting === 'png' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
          PNG (300 dpi)
        </button>
      </div>

      {/* Labels */}
      <section className="mb-6 bg-white rounded-xl border border-gray-200 p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-gray-700">Labels</h2>
          <div className="flex items-center gap-1">
            <span className="text-xs text-gray-500 mr-1">Language</span>
            {(['de', 'en'] as const).map(lang => (
              <button
                key={lang}
                onClick={() => switchLanguage(lang)}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${language === lang ? 'bg-cyan-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
              >
                {lang.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="text-xs text-gray-500">Title (project name)</label>
            <input type="text" value={title} placeholder={placeholders.title} onChange={e => setTitle(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className="text-xs text-gray-500">Document type</label>
            <input type="text" value={documentType} placeholder={placeholders.documentType} onChange={e => setDocumentType(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className="text-xs text-gray-500">Date (free text)</label>
            <input type="text" value={dateText} placeholder={language === 'de' ? 'z. B. 01.01.2026 oder Dezember 2026' : 'e.g. 01.01.2026 or December 2026'} onChange={e => setDateText(e.target.value)} className={inputClass} />
          </div>
          <div className="sm:col-span-2">
            <label className="text-xs text-gray-500">Location</label>
            <input type="text" value={location} placeholder={placeholders.location} onChange={e => setLocation(e.target.value)} className={inputClass} />
          </div>
        </div>
        <div className="mt-4 flex items-center gap-3">
          <label className="text-xs text-gray-500 whitespace-nowrap" htmlFor="cover-shade">Darken picture</label>
          <input id="cover-shade" type="range" min={0} max={60} step={5} value={shade} onChange={e => setShade(Number(e.target.value))} className="w-48 accent-cyan-600" />
          <span className="text-xs text-gray-500 w-10">{shade} %</span>
          <span className="text-xs text-gray-400">for bright pictures, so the white text stays legible</span>
        </div>
      </section>

      {/* Picture */}
      <section className="mb-6 bg-white rounded-xl border border-gray-200 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-gray-700">
            Cover picture
            <span className="ml-2 font-normal text-gray-400">
              {imagesLoading ? '' : `${filtered.length} of ${coverImages.length} · Image Search › Covers`}
            </span>
          </h2>
          <div className="flex items-center gap-2">
            {image.url && (
              <button onClick={() => setImage({ id: null, path: null, url: null })} className="flex items-center gap-1 text-xs text-gray-500 hover:text-red-500">
                <ImageOff className="w-3.5 h-3.5" /> No picture
              </button>
            )}
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                type="text"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search, e.g. Acer, Hydrangea, Meadow"
                className="w-72 rounded-lg border border-gray-300 py-2 pl-8 pr-3 text-sm focus:border-cyan-500 focus:outline-none"
              />
            </div>
          </div>
        </div>
        {image.path && <p className="mb-3 truncate text-xs text-gray-400" title={image.path}>Selected: {image.path}</p>}

        {imagesLoading ? (
          <div className="flex items-center justify-center py-10 text-gray-400"><Loader2 className="w-5 h-5 animate-spin" /></div>
        ) : imagesError ? (
          <p className="text-sm text-red-600">The cover pictures could not be loaded from the image search: {imagesError}</p>
        ) : coverImages.length === 0 ? (
          <p className="text-sm text-gray-500">
            No cover pictures found in the image search. They are read from the Dropbox folder “1_COVER IMAGES”; pictures appear here once the image search has indexed them with a shared link.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
              {filtered.slice(0, shown).map(img => {
                const selected = img.url === image.url;
                return (
                  <button
                    key={img.id}
                    onClick={() => setImage({ id: img.id, path: img.path, url: img.url })}
                    className={`group relative overflow-hidden rounded-lg border-2 text-left ${selected ? 'border-cyan-600' : 'border-transparent hover:border-gray-300'}`}
                    title={img.name}
                  >
                    <div className="aspect-[297/210] bg-gray-100">
                      <img src={img.url} alt={img.name} loading="lazy" className="h-full w-full object-cover" />
                    </div>
                    <p className="truncate px-1 py-0.5 text-[11px] text-gray-600">{img.name}</p>
                    {selected && (
                      <span className="absolute right-1 top-1 rounded-full bg-cyan-600 p-0.5 text-white"><Check className="w-3 h-3" /></span>
                    )}
                  </button>
                );
              })}
            </div>
            {filtered.length > shown && (
              <div className="mt-3 text-center">
                <button onClick={() => setShown(s => s + PICKER_PAGE)} className="text-sm font-medium text-cyan-600 hover:underline">
                  Show more ({filtered.length - shown})
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
};
