import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  X, Loader2, Download, RotateCw, RefreshCw, Wand2, AlertCircle, Layers, RotateCcw, MousePointerClick, Undo2,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  EDITABLE_MATERIALS, GroundMode, PlanLayer, PlanZone, Rotation, VisualPlanResult, ZoneEdit, detectPlanScale,
  generateVisualPlan, loadZoneEdits, saveZoneEdits, surveyLayers,
} from '../../lib/visualPlan/generate';
import {
  LayerAssignment, LayerMode, MATERIALS, MATERIAL_BY_KEY, MaterialKey, defaultAssignment, loadOverrides, saveOverrides,
} from '../../lib/visualPlan/materials';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface VisualPlanModalProps {
  pdfUrl: string;
  planName: string;
  onClose: () => void;
}

const QUALITY: { key: string; label: string; scale: number }[] = [
  { key: 'preview', label: 'Vorschau', scale: 0.35 },
  { key: 'standard', label: 'Standard', scale: 0.6 },
  { key: 'high', label: 'Hoch (Druck)', scale: 1.0 },
];

const MODE_LABELS: Record<LayerMode, string> = {
  hatch: 'Schraffur',
  outline: 'Umriss füllen',
  small: 'Kleine Umrisse',
  fill: 'Wie gezeichnet',
  objects: 'Einzelne Kronen',
};

const PLAN_SCALES = [100, 200, 250, 500, 1000];

interface RenderSettings {
  rotation: Rotation;
  quality: string;
  planScale: number;
  accents: boolean;
  ground: GroundMode;
}

const GROUNDS: { key: GroundMode; label: string; title: string }[] = [
  { key: 'auto', label: 'Grund: automatisch', title: 'Rasen als Grund, ausser der Plan zeichnet seine Rasenflächen selbst ein' },
  { key: 'lawn', label: 'Grund: Rasen', title: 'Alles, was nicht gezeichnet ist, wird Rasen' },
  { key: 'neutral', label: 'Grund: neutral', title: 'Nur gezeichnete Flächen bekommen eine Textur, der Rest bleibt hell' },
];

type Phase = 'loading' | 'survey' | 'generating' | 'done' | 'error';

const materialLabel = (key: MaterialKey | 'none') =>
  key === 'none' ? 'Keine Fläche (Grund)' : MATERIAL_BY_KEY.get(key)?.label ?? key;

/** A clicked area and where the click was, in % of the image. */
interface Selection {
  zone: PlanZone;
  left: number;
  top: number;
  highlightUrl: string;
}

export const VisualPlanModal: React.FC<VisualPlanModalProps> = ({ pdfUrl, planName, onClose }) => {
  const [phase, setPhase] = useState<Phase>('loading');
  const [progress, setProgress] = useState<{ message: string; fraction: number }>({ message: 'PDF laden…', fraction: 0 });
  const [error, setError] = useState('');
  const [layers, setLayers] = useState<PlanLayer[]>([]);
  const [overrides, setOverrides] = useState<Record<string, LayerAssignment>>(() => loadOverrides());
  const [rotation, setRotation] = useState<Rotation>(0);
  const [quality, setQuality] = useState('standard');
  const [imageUrl, setImageUrl] = useState('');
  const [dirty, setDirty] = useState(false);
  const [showMapping, setShowMapping] = useState(false);
  const [planScale, setPlanScale] = useState(200);
  const [accents, setAccents] = useState(true);
  const [ground, setGround] = useState<GroundMode>('auto');
  // Areas re-assigned by clicking, remembered per plan (URL without token).
  const planKey = pdfUrl.split('?')[0];
  const [zoneEdits, setZoneEdits] = useState<ZoneEdit[]>(() => loadZoneEdits(planKey));
  const zoneEditsRef = useRef(zoneEdits);
  const [selection, setSelection] = useState<Selection | null>(null);
  const resultRef = useRef<VisualPlanResult | null>(null);

  const docRef = useRef<PDFDocumentProxy | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const runRef = useRef(0);
  const mountedRef = useRef(true);

  const busy = phase === 'loading' || phase === 'survey' || phase === 'generating';

  const generate = useCallback(async (planLayers: PlanLayer[], settings: RenderSettings) => {
    const doc = docRef.current;
    if (!doc) return;
    const run = ++runRef.current;
    setPhase('generating');
    setError('');
    setSelection(null);
    try {
      const scale = QUALITY.find(q => q.key === settings.quality)?.scale ?? 0.6;
      const result = await generateVisualPlan(doc, planLayers, {
        zoneEdits: zoneEditsRef.current,
        scale,
        rotation: settings.rotation,
        planScale: settings.planScale,
        accents: settings.accents,
        ground: settings.ground,
        onProgress: (message, fraction) => {
          if (mountedRef.current && run === runRef.current) setProgress({ message, fraction });
        },
      });
      if (!mountedRef.current || run !== runRef.current) return;
      resultRef.current = result;
      canvasRef.current = result.canvas;
      setImageUrl(result.canvas.toDataURL('image/jpeg', 0.92));
      setDirty(false);
      setPhase('done');
    } catch (e: unknown) {
      if (!mountedRef.current || run !== runRef.current) return;
      console.error('Visual plan generation failed:', e);
      setError(e instanceof Error ? e.message : 'Der visuelle Plan konnte nicht erstellt werden.');
      setPhase('error');
    }
  }, []);

  // Load PDF, read its layers and create a first image.
  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;
    const loadingTask = pdfjsLib.getDocument({ url: pdfUrl });
    (async () => {
      try {
        const doc = await loadingTask.promise;
        if (cancelled) return;
        docRef.current = doc;
        setPhase('survey');
        const found = await surveyLayers(doc, loadOverrides(), (message, fraction) => {
          if (!cancelled) setProgress({ message, fraction });
        });
        if (cancelled) return;
        if (found.length === 0) {
          setError('Dieses PDF enthält keine Layer. Bitte den Plan in AutoCAD mit Layer-Informationen als PDF plotten.');
          setPhase('error');
          return;
        }
        setLayers(found);
        const detected = (await detectPlanScale(doc)) ?? 200;
        if (cancelled) return;
        setPlanScale(detected);
        await generate(found, { rotation: 0, quality: 'standard', planScale: detected, accents: true, ground: 'auto' });
      } catch (e: unknown) {
        if (cancelled) return;
        console.error('Visual plan: PDF could not be read', e);
        setError('Das PDF konnte nicht gelesen werden.');
        setPhase('error');
      }
    })();
    return () => {
      cancelled = true;
      mountedRef.current = false;
      loadingTask.destroy();
      docRef.current = null;
    };
  }, [pdfUrl, generate]);

  // Close with Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const updateAssignment = (layer: PlanLayer, patch: Partial<LayerAssignment>) => {
    const next: LayerAssignment = { ...layer.assignment, ...patch };
    if (patch.material && patch.material !== 'ignore' && !patch.mode) {
      // Pick a sensible mode for the new material unless one was chosen.
      const def = defaultAssignment(layer.name);
      next.mode = def.material === patch.material
        ? def.mode
        : MATERIALS.find(m => m.key === patch.material)?.defaultMode ?? next.mode;
    }
    const nextOverrides = { ...overrides, [layer.shortName]: next };
    setOverrides(nextOverrides);
    saveOverrides(nextOverrides);
    setLayers(prev => prev.map(l => (l.id === layer.id ? { ...l, assignment: next } : l)));
    setDirty(true);
  };

  const resetMapping = () => {
    setOverrides({});
    saveOverrides({});
    setLayers(prev => prev.map(l => ({ ...l, assignment: defaultAssignment(l.name) })));
    setDirty(true);
  };

  const settings: RenderSettings = { rotation, quality, planScale, accents, ground };

  /** Applies a changed setting and renders again right away (or later if busy). */
  const rerender = (patch: Partial<RenderSettings>) => {
    if (busy) setDirty(true);
    else generate(layers, { ...settings, ...patch });
  };

  const rotate = () => {
    const next = ((rotation + 90) % 360) as Rotation;
    setRotation(next);
    rerender({ rotation: next });
  };

  const changeQuality = (q: string) => {
    setQuality(q);
    rerender({ quality: q });
  };

  const changePlanScale = (v: number) => {
    setPlanScale(v);
    rerender({ planScale: v });
  };

  const changeGround = (g: GroundMode) => {
    setGround(g);
    rerender({ ground: g });
  };

  /** Click on the plan: select the area under the pointer. */
  const pickZone = (e: React.MouseEvent<HTMLImageElement>) => {
    const result = resultRef.current;
    if (busy || !result) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const fx = (e.clientX - rect.left) / rect.width;
    const fy = (e.clientY - rect.top) / rect.height;
    const zone = result.zoneAt(fx * result.canvas.width, fy * result.canvas.height);
    if (!zone) return;
    setSelection({
      zone,
      left: fx * 100,
      top: fy * 100,
      highlightUrl: zone.highlight ? zone.highlight.toDataURL('image/png') : '',
    });
  };

  const applyZoneEdits = (next: ZoneEdit[]) => {
    zoneEditsRef.current = next;
    setZoneEdits(next);
    saveZoneEdits(planKey, next);
    setSelection(null);
    if (busy) setDirty(true);
    else generate(layers, settings);
  };

  const changeZone = (to: MaterialKey | 'none') => {
    if (!selection || selection.zone.material === 'none' || to === selection.zone.material) return;
    const { x, y, material } = selection.zone;
    applyZoneEdits([...zoneEdits, { x, y, from: material, to }]);
  };

  const toggleAccents = () => {
    setAccents(!accents);
    rerender({ accents: !accents });
  };

  const download = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob(blob => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${planName.replace(/[^a-zA-Z0-9._-]+/g, '_')}_visuell.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  };

  const visibleLayers = layers
    .filter(l => l.coverage > 0 && !l.isFrame)
    .sort((a, b) => {
      const ia = a.assignment.material === 'ignore' ? 1 : 0;
      const ib = b.assignment.material === 'ignore' ? 1 : 0;
      return ia - ib || a.shortName.localeCompare(b.shortName);
    });

  const shown = resultRef.current?.materials;
  const usedMaterials = MATERIALS.filter(m => shown
    ? shown.includes(m.key)
    : m.key === 'lawn' || layers.some(l => !l.isFrame && l.assignment.material === m.key));

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-gray-900/95">
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-gray-200 shrink-0 flex-wrap gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Wand2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <h3 className="text-sm font-semibold text-gray-800 truncate">Visueller Plan – {planName}</h3>
          <span className="text-[10px] uppercase tracking-wide bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded">Prototyp</span>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={quality}
            onChange={e => changeQuality(e.target.value)}
            disabled={busy}
            className="text-xs px-2 py-1.5 border border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-emerald-400 disabled:opacity-50"
            title="Auflösung"
          >
            {QUALITY.map(q => <option key={q.key} value={q.key}>{q.label}</option>)}
          </select>
          <select
            value={planScale}
            onChange={e => changePlanScale(Number(e.target.value))}
            disabled={busy}
            className="text-xs px-2 py-1.5 border border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-emerald-400 disabled:opacity-50"
            title="Massstab des Plans (bestimmt die Grösse der Texturen)"
          >
            {[...new Set([...PLAN_SCALES, planScale])].sort((a, b) => a - b).map(v => (
              <option key={v} value={v}>1:{v}</option>
            ))}
          </select>
          <select
            value={ground}
            onChange={e => changeGround(e.target.value as GroundMode)}
            disabled={busy}
            className="text-xs px-2 py-1.5 border border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-emerald-400 disabled:opacity-50"
            title={GROUNDS.find(g => g.key === ground)?.title}
          >
            {GROUNDS.map(g => <option key={g.key} value={g.key} title={g.title}>{g.label}</option>)}
          </select>
          <label className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs text-gray-700 cursor-pointer select-none" title="Rote und blühende Bäume zwischen die neuen Bäume mischen">
            <input
              type="checkbox"
              checked={accents}
              onChange={toggleAccents}
              disabled={busy}
              className="accent-emerald-600"
            />
            Akzentbäume
          </label>
          <button
            onClick={rotate}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs rounded-lg transition-colors disabled:opacity-50"
            title="Um 90° drehen"
          >
            <RotateCw className="w-3.5 h-3.5" />
            Drehen
          </button>
          <button
            onClick={() => setShowMapping(v => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg transition-colors ${
              showMapping ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Layer-Zuordnung
          </button>
          {dirty && (
            <button
              onClick={() => generate(layers, settings)}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs rounded-lg transition-colors disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Neu erzeugen
            </button>
          )}
          <button
            onClick={download}
            disabled={phase !== 'done'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-cyan-600 hover:bg-cyan-700 text-white text-xs rounded-lg transition-colors disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            PNG herunterladen
          </button>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-600 transition-colors"
            title="Schliessen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="flex-1 flex min-h-0">
        {/* Preview */}
        <div className="flex-1 relative flex items-center justify-center p-4 min-w-0">
          {imageUrl && (
            <div className="relative max-w-full max-h-full flex">
              <img
                src={imageUrl}
                alt={`Visueller Plan ${planName}`}
                onClick={pickZone}
                className={`max-w-full max-h-[calc(100vh-7rem)] object-contain rounded-lg shadow-2xl transition-opacity ${busy ? 'opacity-40' : 'cursor-crosshair'}`}
                title="Auf eine Fläche klicken, um ihr Material zu ändern"
              />
              {selection?.highlightUrl && (
                <img
                  src={selection.highlightUrl}
                  alt=""
                  className="absolute inset-0 w-full h-full opacity-45 pointer-events-none rounded-lg mix-blend-multiply"
                />
              )}
              {selection && (
                <div
                  className="absolute z-10 bg-white rounded-lg shadow-xl border border-gray-200 p-3 w-60 text-xs"
                  style={{
                    left: `${Math.min(selection.left, 70)}%`,
                    top: `${Math.min(selection.top, 75)}%`,
                    transform: 'translate(8px, 8px)',
                  }}
                  onClick={e => e.stopPropagation()}
                >
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div>
                      <div className="text-[10px] uppercase tracking-wide text-gray-400">Fläche</div>
                      <div className="font-medium text-gray-800">{materialLabel(selection.zone.material)}</div>
                    </div>
                    <button
                      onClick={() => setSelection(null)}
                      className="p-0.5 rounded hover:bg-gray-100 text-gray-400 hover:text-gray-600"
                      title="Schliessen"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {selection.zone.material === 'none' ? (
                    <p className="text-gray-500">
                      Hier ist keine Fläche gezeichnet. Den Grund (Rasen oder neutral) oben im Fenster wählen.
                    </p>
                  ) : (
                    <label className="block">
                      <span className="text-gray-500">Ändern in</span>
                      <select
                        autoFocus
                        value={selection.zone.material}
                        onChange={e => changeZone(e.target.value as MaterialKey | 'none')}
                        className="mt-1 w-full text-xs px-1.5 py-1 border border-gray-200 rounded bg-white focus:outline-none focus:ring-1 focus:ring-emerald-400"
                      >
                        {EDITABLE_MATERIALS.map(k => <option key={k} value={k}>{materialLabel(k)}</option>)}
                        <option value="none">{materialLabel('none')}</option>
                      </select>
                    </label>
                  )}
                </div>
              )}
            </div>
          )}
          {busy && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="bg-white rounded-xl shadow-xl px-6 py-5 w-80">
                <div className="flex items-center gap-2 mb-3">
                  <Loader2 className="w-4 h-4 text-emerald-600 animate-spin" />
                  <p className="text-sm font-medium text-gray-800">
                    {phase === 'generating' ? 'Visuellen Plan erstellen…' : 'Plan analysieren…'}
                  </p>
                </div>
                <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all"
                    style={{ width: `${Math.round(progress.fraction * 100)}%` }}
                  />
                </div>
                <p className="text-xs text-gray-500 mt-2 truncate">{progress.message}</p>
              </div>
            </div>
          )}
          {phase === 'error' && (
            <div className="bg-white rounded-xl shadow-xl px-6 py-5 max-w-md">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
                <p className="text-sm text-gray-700">{error}</p>
              </div>
            </div>
          )}
        </div>

        {/* Side panel: legend + layer mapping */}
        <aside className="w-80 shrink-0 bg-white border-l border-gray-200 overflow-y-auto hidden md:block">
          <div className="p-4 border-b border-gray-100">
            <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Texturen</h4>
            <ul className="space-y-1.5">
              {usedMaterials.map(m => (
                <li key={m.key} className="flex items-center gap-2 text-xs text-gray-700">
                  <span className="w-3.5 h-3.5 rounded border border-gray-300" style={{ backgroundColor: m.swatch }} />
                  {m.label}
                </li>
              ))}
            </ul>
          </div>

          <div className="p-4 border-b border-gray-100">
            <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2 flex items-center gap-1.5">
              <MousePointerClick className="w-3.5 h-3.5" />
              Flächen bearbeiten
            </h4>
            <p className="text-[11px] text-gray-400">
              Auf eine Fläche im Plan klicken und ein anderes Material wählen. Gilt nur für diesen Plan.
            </p>
            {zoneEdits.length > 0 && (
              <>
                <ul className="mt-2 space-y-1">
                  {zoneEdits.map((edit, i) => (
                    <li key={i} className="flex items-center gap-1.5 text-xs text-gray-700">
                      <span className="flex-1 min-w-0 truncate" title={`${materialLabel(edit.from)} → ${materialLabel(edit.to)}`}>
                        {materialLabel(edit.from)} → {materialLabel(edit.to)}
                      </span>
                      <button
                        onClick={() => applyZoneEdits(zoneEdits.filter((_, j) => j !== i))}
                        disabled={busy}
                        className="p-0.5 rounded text-gray-400 hover:text-gray-700 hover:bg-gray-100 disabled:opacity-50"
                        title="Änderung entfernen"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="flex gap-3 mt-2">
                  <button
                    onClick={() => applyZoneEdits(zoneEdits.slice(0, -1))}
                    disabled={busy}
                    className="inline-flex items-center gap-1 text-[11px] text-gray-500 hover:text-gray-800 disabled:opacity-50"
                  >
                    <Undo2 className="w-3 h-3" />
                    Rückgängig
                  </button>
                  <button
                    onClick={() => applyZoneEdits([])}
                    disabled={busy}
                    className="inline-flex items-center gap-1 text-[11px] text-gray-500 hover:text-gray-800 disabled:opacity-50"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Alle zurücksetzen
                  </button>
                </div>
              </>
            )}
          </div>

          {showMapping && (
            <div className="p-4">
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">CAD-Layer → Textur</h4>
                <button
                  onClick={resetMapping}
                  className="inline-flex items-center gap-1 text-[11px] text-gray-400 hover:text-gray-700"
                  title="Eigene Zuordnungen verwerfen"
                >
                  <RotateCcw className="w-3 h-3" />
                  Standard
                </button>
              </div>
              <p className="text-[11px] text-gray-400 mb-3">
                Änderungen werden in diesem Browser gespeichert und gelten für alle Pläne mit denselben Layernamen.
              </p>
              <ul className="space-y-2">
                {visibleLayers.map(l => (
                  <li key={l.id} className={`text-xs ${l.assignment.material === 'ignore' ? 'opacity-60' : ''}`}>
                    <div className="font-medium text-gray-700 truncate" title={l.name}>{l.shortName}</div>
                    <div className="flex gap-1 mt-1">
                      <select
                        value={l.assignment.material}
                        onChange={e => updateAssignment(l, { material: e.target.value as MaterialKey | 'ignore' })}
                        className="flex-1 min-w-0 text-[11px] px-1.5 py-1 border border-gray-200 rounded bg-white"
                      >
                        <option value="ignore">– ignorieren –</option>
                        {MATERIALS.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
                      </select>
                      {l.assignment.material !== 'ignore' && l.assignment.material !== 'lines' && (
                        <select
                          value={l.assignment.mode}
                          onChange={e => updateAssignment(l, { mode: e.target.value as LayerMode })}
                          className="w-28 text-[11px] px-1.5 py-1 border border-gray-200 rounded bg-white"
                          title="Wie aus der Zeichnung eine Fläche wird"
                        >
                          {(Object.keys(MODE_LABELS) as LayerMode[]).map(k => (
                            <option key={k} value={k}>{MODE_LABELS[k]}</option>
                          ))}
                        </select>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="p-4 text-[11px] text-gray-400 border-t border-gray-100">
            Texturen und Bäume aus den Enea Adobe-Bibliotheken (Textures 1, Trees Plan 1,
            Perennials &amp; Grasses Plan 1). Austauschen unter
            <code className="mx-1 text-gray-500">public/visual-plan/</code>.
          </div>
        </aside>
      </div>
    </div>
  );
};
