import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  X, Loader2, Download, RotateCw, RefreshCw, Wand2, AlertCircle, Layers, RotateCcw, MousePointerClick, Undo2, Type, FileText,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  EDITABLE_MATERIALS, GroundMode, PlanLayer, PlanZone, Rotation, VisualPlanResult, ZoneEdit, detectPlanScale,
  generateVisualPlan, loadZoneEdits, saveZoneEdits, surveyLayers,
} from '../../lib/visualPlan/generate';
import {
  GROUP_LABELS, LayerAssignment, LayerMode, MATERIALS, MATERIAL_BY_KEY, MaterialGroup, MaterialKey, defaultAssignment, loadOverrides,
  saveOverrides,
} from '../../lib/visualPlan/materials';
import {
  LabelBox, PlanLabel, createVisualPlanSheet, loadLabels, planWithLabels, saveLabels,
} from '../../lib/visualPlan/sheet';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface VisualPlanModalProps {
  pdfUrl: string;
  planName: string;
  /** Project the plan belongs to – first part of the sheet's title line. */
  projectName?: string | null;
  onClose: () => void;
}

/** A label being written or changed, and where its editor sits (% of the image). */
interface LabelDraft {
  id: string | null;
  x: number;
  y: number;
  text: string;
  left: number;
  top: number;
}

/**
 * scale: pixels per PDF point for finding the areas; pxPerMeter: resolution
 * the image is painted at (lines come straight from the PDF, so it stays
 * sharp); maxPixels caps the image size for very large sheets.
 */
const QUALITY: { key: string; label: string; scale: number; pxPerMeter: number; maxPixels: number }[] = [
  { key: 'preview', label: 'Preview', scale: 0.35, pxPerMeter: 8, maxPixels: 6e6 },
  { key: 'standard', label: 'Standard', scale: 0.6, pxPerMeter: 20, maxPixels: 16e6 },
  { key: 'high', label: 'High (print)', scale: 1.0, pxPerMeter: 32, maxPixels: 36e6 },
];
const PT_PER_M = 72 / 0.0254; // PDF points per metre at 1:1

/**
 * Options for the generator from the modal's settings. `paintQuality` only
 * changes the painted resolution: the areas (and so the trees chosen) stay
 * exactly those of the plan on screen.
 */
const renderOptions = (settings: RenderSettings, zoneEdits: ZoneEdit[], paintQuality = settings.quality) => {
  const find = (key: string) => QUALITY.find(x => x.key === key) ?? QUALITY[1];
  const q = find(paintQuality);
  return {
    zoneEdits,
    scale: find(settings.quality).scale,
    outputScale: (q.pxPerMeter * settings.planScale) / PT_PER_M,
    maxPixels: q.maxPixels,
    rotation: settings.rotation,
    planScale: settings.planScale,
    accents: settings.accents,
    ground: settings.ground,
  };
};

const MODE_LABELS: Record<LayerMode, string> = {
  hatch: 'Hatch',
  outline: 'Fill outline',
  small: 'Small outlines',
  fill: 'As drawn',
  objects: 'Single crowns',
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
  { key: 'auto', label: 'Ground: auto', title: 'Lawn as ground, unless the plan draws its lawn areas itself' },
  { key: 'lawn', label: 'Ground: lawn', title: 'Everything that is not drawn becomes lawn' },
  { key: 'neutral', label: 'Ground: neutral', title: 'Only drawn areas get a texture, the rest stays light' },
];

type Phase = 'loading' | 'survey' | 'generating' | 'done' | 'error';

const materialLabel = (key: MaterialKey | 'none') =>
  key === 'none' ? 'No area (ground)' : MATERIAL_BY_KEY.get(key)?.label ?? key;

const thumbUrl = (key: MaterialKey) => `${import.meta.env.BASE_URL ?? '/'}visual-plan/textures/thumbs/${key}.jpg`;

/** Materials by catalogue section, in paint order within a section. */
const groupMaterials = (keys: MaterialKey[]) =>
  (Object.keys(GROUP_LABELS) as MaterialGroup[])
    .map(group => [group, MATERIALS.filter(m => m.group === group && keys.includes(m.key))] as const)
    .filter(([, mats]) => mats.length > 0);
const MATERIAL_GROUPS = groupMaterials(MATERIALS.map(m => m.key));
const PICKER_GROUPS = groupMaterials(EDITABLE_MATERIALS);

/** A clicked area and where the click was, in % of the image. */
interface Selection {
  zone: PlanZone;
  left: number;
  top: number;
  highlightUrl: string;
}

export const VisualPlanModal: React.FC<VisualPlanModalProps> = ({ pdfUrl, planName, projectName, onClose }) => {
  const [phase, setPhase] = useState<Phase>('loading');
  const [progress, setProgress] = useState<{ message: string; fraction: number }>({ message: 'Loading PDF…', fraction: 0 });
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
  // Area names on the plan, remembered per plan like the area edits.
  const [labels, setLabels] = useState<PlanLabel[]>(() => loadLabels(planKey));
  const labelsRef = useRef(labels);
  const labelBoxesRef = useRef<LabelBox[]>([]);
  const [labelMode, setLabelMode] = useState(false);
  const [labelDraft, setLabelDraft] = useState<LabelDraft | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetTitle, setSheetTitle] = useState(() => [projectName?.trim() || planName, 'Design', 'Site plan'].join(' | '));
  const [sheetPage, setSheetPage] = useState('1');
  const [sheetNorth, setSheetNorth] = useState(true);
  const [sheetBusy, setSheetBusy] = useState(false);
  const [sheetProgress, setSheetProgress] = useState('');

  const docRef = useRef<PDFDocumentProxy | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const runRef = useRef(0);
  const mountedRef = useRef(true);

  const busy = phase === 'loading' || phase === 'survey' || phase === 'generating';

  /** Puts the labels on a copy of the plan and shows it (fast – no new render). */
  const showWithLabels = useCallback(async (result: VisualPlanResult, list: PlanLabel[]) => {
    const { canvas, boxes } = await planWithLabels(result.canvas, list, result.toCanvas);
    canvasRef.current = canvas;
    labelBoxesRef.current = boxes;
    // A blob URL: a data URL of a large image would be many megabytes of text.
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    if (!blob) return;
    setImageUrl(previous => {
      if (previous) URL.revokeObjectURL(previous);
      return URL.createObjectURL(blob);
    });
  }, []);

  const generate = useCallback(async (planLayers: PlanLayer[], settings: RenderSettings) => {
    const doc = docRef.current;
    if (!doc) return;
    const run = ++runRef.current;
    setPhase('generating');
    setError('');
    setSelection(null);
    try {
      const result = await generateVisualPlan(doc, planLayers, {
        ...renderOptions(settings, zoneEditsRef.current),
        onProgress: (message, fraction) => {
          if (mountedRef.current && run === runRef.current) setProgress({ message, fraction });
        },
      });
      if (!mountedRef.current || run !== runRef.current) return;
      resultRef.current = result;
      await showWithLabels(result, labelsRef.current);
      if (!mountedRef.current || run !== runRef.current) return;
      setDirty(false);
      setPhase('done');
    } catch (e: unknown) {
      if (!mountedRef.current || run !== runRef.current) return;
      console.error('Visual plan generation failed:', e);
      setError(e instanceof Error ? e.message : 'The visual plan could not be created.');
      setPhase('error');
    }
  }, [showWithLabels]);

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
          setError('This PDF has no layers. Please plot the plan from AutoCAD as a PDF with layer information.');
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
        setError('The PDF could not be read.');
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

  /** Click on the plan: edit a label, place a new one, or select the area under the pointer. */
  const pickZone = (e: React.MouseEvent<HTMLImageElement>) => {
    const result = resultRef.current;
    if (busy || !result) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const fx = (e.clientX - rect.left) / rect.width;
    const fy = (e.clientY - rect.top) / rect.height;
    const cx = fx * result.canvas.width;
    const cy = fy * result.canvas.height;
    const pad = result.canvas.width * 0.004;
    const hit = labelBoxesRef.current.find(b => cx >= b.x - pad && cx <= b.x + b.w + pad && cy >= b.y - pad && cy <= b.y + b.h + pad);
    if (hit || labelMode) {
      setSelection(null);
      const label = hit && labels.find(l => l.id === hit.id);
      if (label) {
        setLabelDraft({ id: label.id, x: label.x, y: label.y, text: label.text, left: fx * 100, top: fy * 100 });
      } else {
        const zone = result.zoneAt(cx, cy);
        if (zone) setLabelDraft({ id: null, x: zone.x, y: zone.y, text: '', left: fx * 100, top: fy * 100 });
      }
      return;
    }
    setLabelDraft(null);
    const zone = result.zoneAt(cx, cy);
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
    if (!selection || !selection.zone.editable || to === selection.zone.material) return;
    const { x, y, material } = selection.zone;
    applyZoneEdits([...zoneEdits, { x, y, from: material, to }]);
  };

  const applyLabels = (next: PlanLabel[]) => {
    labelsRef.current = next;
    setLabels(next);
    saveLabels(planKey, next);
    setLabelDraft(null);
    if (resultRef.current) showWithLabels(resultRef.current, next);
  };

  const saveLabelDraft = () => {
    if (!labelDraft) return;
    const text = labelDraft.text.trim();
    if (!text) {
      if (labelDraft.id) applyLabels(labels.filter(l => l.id !== labelDraft.id));
      else setLabelDraft(null);
      return;
    }
    if (labelDraft.id) {
      applyLabels(labels.map(l => (l.id === labelDraft.id ? { ...l, text } : l)));
    } else {
      const id = `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      applyLabels([...labels, { id, x: labelDraft.x, y: labelDraft.y, text }]);
    }
  };

  const downloadSheet = async () => {
    const current = resultRef.current;
    const pdf = docRef.current;
    if (!current || !pdf) return;
    setSheetBusy(true);
    try {
      // The sheet is for printing: render at print resolution unless the plan already is.
      const result = quality === 'high'
        ? current
        : await generateVisualPlan(pdf, layers, {
          ...renderOptions(settings, zoneEditsRef.current, 'high'),
          onProgress: (message, fraction) => setSheetProgress(`${Math.round(fraction * 100)}% · ${message}`),
        });
      setSheetProgress('Laying out the sheet…');
      const doc = await createVisualPlanSheet({
        canvas: result.canvas,
        labels,
        toCanvas: result.toCanvas,
        siteBox: result.siteBox,
        subtitle: sheetTitle,
        pageNumber: sheetPage,
        northAngle: sheetNorth ? result.northAngle : null,
      });
      const stamp = new Date().toISOString().slice(2, 10).replace(/-/g, '');
      doc.save(`${stamp}_${(projectName?.trim() || planName).replace(/[^\p{L}\p{N}_-]+/gu, '_')}_Site_plan.pdf`);
      setSheetOpen(false);
    } catch (e) {
      console.error('Visual plan sheet failed:', e);
      setError('The A3 sheet could not be created.');
    } finally {
      setSheetBusy(false);
      setSheetProgress('');
    }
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
      a.download = `${planName.replace(/[^a-zA-Z0-9._-]+/g, '_')}_visual.jpg`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/jpeg', 0.93); // a PNG of a textured plan this size would be tens of megabytes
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
          <h3 className="text-sm font-semibold text-gray-800 truncate">Visual plan – {planName}</h3>
          <span className="text-[10px] uppercase tracking-wide bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded">Prototype</span>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={quality}
            onChange={e => changeQuality(e.target.value)}
            disabled={busy}
            className="text-xs px-2 py-1.5 border border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-emerald-400 disabled:opacity-50"
            title="Resolution"
          >
            {QUALITY.map(q => <option key={q.key} value={q.key}>{q.label}</option>)}
          </select>
          <select
            value={planScale}
            onChange={e => changePlanScale(Number(e.target.value))}
            disabled={busy}
            className="text-xs px-2 py-1.5 border border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-1 focus:ring-emerald-400 disabled:opacity-50"
            title="Plan scale (sets the size of the textures)"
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
          <label className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs text-gray-700 cursor-pointer select-none" title="Mix red and flowering trees in among the new trees">
            <input
              type="checkbox"
              checked={accents}
              onChange={toggleAccents}
              disabled={busy}
              className="accent-emerald-600"
            />
            Accent trees
          </label>
          <button
            onClick={rotate}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs rounded-lg transition-colors disabled:opacity-50"
            title="Rotate by 90°"
          >
            <RotateCw className="w-3.5 h-3.5" />
            Rotate
          </button>
          <button
            onClick={() => setShowMapping(v => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg transition-colors ${
              showMapping ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Layer mapping
          </button>
          {dirty && (
            <button
              onClick={() => generate(layers, settings)}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs rounded-lg transition-colors disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Regenerate
            </button>
          )}
          <button
            onClick={() => { setLabelMode(v => !v); setSelection(null); setLabelDraft(null); }}
            disabled={phase !== 'done'}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg transition-colors disabled:opacity-50 ${
              labelMode ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
            }`}
            title="Click on the plan to place an area name, e.g. “Lake garden”"
          >
            <Type className="w-3.5 h-3.5" />
            Add label
          </button>
          <div className="relative">
            <button
              onClick={() => setSheetOpen(v => !v)}
              disabled={phase !== 'done'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs rounded-lg transition-colors disabled:opacity-50"
              title="Booklet page: the plan with enea header, labels and north arrow"
            >
              <FileText className="w-3.5 h-3.5" />
              A3 sheet
            </button>
            {sheetOpen && (
              <div className="absolute right-0 top-full mt-2 z-20 w-80 bg-white rounded-lg shadow-xl border border-gray-200 p-3 text-xs space-y-2.5">
                <label className="block">
                  <span className="text-gray-500">Title line</span>
                  <input
                    value={sheetTitle}
                    onChange={e => setSheetTitle(e.target.value)}
                    className="mt-1 w-full px-2 py-1.5 border border-gray-200 rounded-md focus:outline-none focus:ring-1 focus:ring-emerald-400"
                  />
                </label>
                <div className="flex items-end gap-3">
                  <label className="block w-20">
                    <span className="text-gray-500">Page</span>
                    <input
                      value={sheetPage}
                      onChange={e => setSheetPage(e.target.value)}
                      className="mt-1 w-full px-2 py-1.5 border border-gray-200 rounded-md focus:outline-none focus:ring-1 focus:ring-emerald-400"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5 pb-2 text-gray-700 cursor-pointer select-none" title="Assumes north is up on the CAD sheet">
                    <input type="checkbox" checked={sheetNorth} onChange={e => setSheetNorth(e.target.checked)} className="accent-emerald-600" />
                    North arrow
                  </label>
                </div>
                <p className="text-[11px] text-gray-400">
                  A3 landscape, framed around the garden, rendered at print resolution. Labels: use “Add label” first.
                </p>
                <button
                  onClick={downloadSheet}
                  disabled={sheetBusy}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-cyan-600 hover:bg-cyan-700 text-white rounded-lg transition-colors disabled:opacity-50"
                >
                  {sheetBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  Download PDF
                </button>
                {sheetProgress && <p className="text-[11px] text-gray-500 truncate" title={sheetProgress}>{sheetProgress}</p>}
              </div>
            )}
          </div>
          <button
            onClick={download}
            disabled={phase !== 'done'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-cyan-600 hover:bg-cyan-700 text-white text-xs rounded-lg transition-colors disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            Download JPG
          </button>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-600 transition-colors"
            title="Close"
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
                alt={`Visual plan ${planName}`}
                onClick={pickZone}
                className={`max-w-full max-h-[calc(100vh-7rem)] object-contain rounded-lg shadow-2xl transition-opacity ${busy ? 'opacity-40' : labelMode ? 'cursor-text' : 'cursor-crosshair'}`}
                title={labelMode ? 'Click where the label should go' : 'Click an area to change its material, or a label to edit it'}
              />
              {labelDraft && (
                <div
                  className="absolute z-10 bg-white rounded-lg shadow-xl border border-gray-200 p-3 w-64 text-xs"
                  style={{
                    left: `${Math.min(labelDraft.left, 72)}%`,
                    top: `${Math.min(labelDraft.top, 70)}%`,
                    transform: 'translate(8px, 8px)',
                  }}
                  onClick={e => e.stopPropagation()}
                >
                  <div className="text-[10px] uppercase tracking-wide text-gray-400 mb-1">{labelDraft.id ? 'Edit label' : 'New label'}</div>
                  <textarea
                    autoFocus
                    rows={2}
                    value={labelDraft.text}
                    onChange={e => setLabelDraft({ ...labelDraft, text: e.target.value })}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) saveLabelDraft();
                      if (e.key === 'Escape') { e.stopPropagation(); setLabelDraft(null); }
                    }}
                    placeholder="e.g. Lake garden"
                    className="w-full px-2 py-1.5 border border-gray-200 rounded-md resize-none focus:outline-none focus:ring-1 focus:ring-emerald-400"
                  />
                  <p className="text-[10px] text-gray-400 mt-0.5">New line for a second row. Ctrl/⌘ + Enter saves.</p>
                  <div className="flex items-center justify-between mt-2">
                    {labelDraft.id ? (
                      <button
                        onClick={() => applyLabels(labels.filter(l => l.id !== labelDraft.id))}
                        className="text-red-600 hover:text-red-700"
                      >
                        Remove
                      </button>
                    ) : <span />}
                    <div className="flex gap-2">
                      <button onClick={() => setLabelDraft(null)} className="px-2 py-1 rounded-md text-gray-600 hover:bg-gray-100">Cancel</button>
                      <button onClick={saveLabelDraft} className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white">Save</button>
                    </div>
                  </div>
                </div>
              )}
              {selection?.highlightUrl && (
                <img
                  src={selection.highlightUrl}
                  alt=""
                  className="absolute inset-0 w-full h-full opacity-45 pointer-events-none rounded-lg mix-blend-multiply"
                />
              )}
              {selection && (
                <div
                  className="absolute z-10 bg-white rounded-lg shadow-xl border border-gray-200 p-3 w-96 text-xs"
                  style={{
                    left: `${Math.min(selection.left, 56)}%`,
                    top: `${Math.min(selection.top, 25)}%`,
                    transform: 'translate(8px, 8px)',
                  }}
                  onClick={e => e.stopPropagation()}
                >
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div>
                      <div className="text-[10px] uppercase tracking-wide text-gray-400">Area</div>
                      <div className="font-medium text-gray-800">{materialLabel(selection.zone.material)}</div>
                    </div>
                    <button
                      onClick={() => setSelection(null)}
                      className="p-0.5 rounded hover:bg-gray-100 text-gray-400 hover:text-gray-600"
                      title="Close"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {!selection.zone.editable ? (
                    <p className="text-gray-500">
                      No area is drawn here. Choose the ground (lawn or neutral) at the top of the window.
                    </p>
                  ) : (
                    <div className="max-h-[min(30rem,60vh)] overflow-y-auto -mx-1 px-1">
                      <div className="text-gray-500 mb-1">Change to · {EDITABLE_MATERIALS.length} materials, scroll for more</div>
                      {PICKER_GROUPS.map(([group, mats]) => (
                        <div key={group} className="mb-2">
                          <div className="text-[10px] uppercase tracking-wide text-gray-400 mb-1">{GROUP_LABELS[group]}</div>
                          <div className="grid grid-cols-4 gap-1.5">
                            {mats.map(m => (
                              <button
                                key={m.key}
                                onClick={() => changeZone(m.key)}
                                className={`group self-start text-left rounded-md p-0.5 border transition-colors ${
                                  m.key === selection.zone.material ? 'border-emerald-500 bg-emerald-50' : 'border-transparent hover:border-gray-300'
                                }`}
                                title={m.label}
                              >
                                <span
                                  className="block w-full aspect-square rounded bg-cover bg-center"
                                  style={{ backgroundColor: m.swatch, backgroundImage: `url(${thumbUrl(m.key)})` }}
                                />
                                <span className="block mt-0.5 text-[10px] leading-tight text-gray-600 line-clamp-2 hyphens-auto" lang="en">{m.label}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                      <button
                        onClick={() => changeZone('none')}
                        className="w-full mt-1 px-2 py-1.5 rounded-md border border-dashed border-gray-300 text-gray-600 hover:bg-gray-50"
                      >
                        {materialLabel('none')}
                      </button>
                    </div>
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
                    {phase === 'generating' ? 'Creating visual plan…' : 'Analysing plan…'}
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
            <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Textures</h4>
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
              Edit areas
            </h4>
            <p className="text-[11px] text-gray-400">
              Click an area on the plan and choose another material. Applies to this plan only.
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
                        title="Remove change"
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
                    Undo
                  </button>
                  <button
                    onClick={() => applyZoneEdits([])}
                    disabled={busy}
                    className="inline-flex items-center gap-1 text-[11px] text-gray-500 hover:text-gray-800 disabled:opacity-50"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset all
                  </button>
                </div>
              </>
            )}
          </div>

          {showMapping && (
            <div className="p-4">
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">CAD layer → texture</h4>
                <button
                  onClick={resetMapping}
                  className="inline-flex items-center gap-1 text-[11px] text-gray-400 hover:text-gray-700"
                  title="Discard your own mappings"
                >
                  <RotateCcw className="w-3 h-3" />
                  Defaults
                </button>
              </div>
              <p className="text-[11px] text-gray-400 mb-3">
                Changes are saved in this browser and apply to all plans with the same layer names.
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
                        <option value="ignore">– ignore –</option>
                        {MATERIAL_GROUPS.map(([group, mats]) => (
                          <optgroup key={group} label={GROUP_LABELS[group]}>
                            {mats.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
                          </optgroup>
                        ))}
                      </select>
                      {l.assignment.material !== 'ignore' && l.assignment.material !== 'lines' && (
                        <select
                          value={l.assignment.mode}
                          onChange={e => updateAssignment(l, { mode: e.target.value as LayerMode })}
                          className="w-28 text-[11px] px-1.5 py-1 border border-gray-200 rounded bg-white"
                          title="How the drawing becomes an area"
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
            Textures and trees from the Enea Adobe libraries (Textures 1, Trees Plan 1,
            Perennials &amp; Grasses Plan 1). Replace them under
            <code className="mx-1 text-gray-500">public/visual-plan/</code>.
          </div>
        </aside>
      </div>
    </div>
  );
};
