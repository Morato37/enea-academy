import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Grid3x3, Loader2, Plus, Search, Shuffle, Trash2, AlertTriangle, Download, FileDown } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { loadZoneAreas } from '../lib/plantCategories';
import {
  addSpecies,
  buildSpecies,
  calculatedQuantities,
  distinctColors,
  textColorOn,
  generateLayout,
  makeBed,
  matureDiameter,
  POT_SIZES,
  quantities,
} from '../lib/plantingPlan';
import type { ExcludedPlant, PlanSpecies, PlantingLayout, PlantRole, PotSize } from '../lib/plantingPlan';
import { PlanView } from '../components/PlantingPlan/PlanView';
import { exportPlantingPlanPdf } from '../lib/plantingPlan/pdf';
import { useSelections } from '../contexts/SelectionsContext';
import { invasiveLabel, isInvasiveIn } from '../lib/invasive';
import { InvasiveBadge } from '../components/Invasive/InvasiveBadge';

const STORAGE_KEY = 'planting-plan-state';
const ROLES: PlantRole[] = ['Structural', 'Companion', 'Ground Cover', 'Free Floaters'];
const DEFAULT_AREA = 6;

interface StoredState {
  areaM2: number;
  species: PlanSpecies[];
  excluded: ExcludedPlant[];
  seed: number;
  /** Project the plants were imported from (shown in the PDF header). */
  projectName?: string | null;
  /** Country of the imported project's site (invasive warnings). */
  projectCountry?: string | null;
}

/** Router state when opened from the selections page. */
export interface PlantingPlanHandover {
  projectId: string;
  zoneId?: string | null;
}

function loadState(): StoredState | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StoredState) : null;
  } catch {
    return null;
  }
}

/** Removes characters that would break a PostgREST or() filter. */
const cleanQuery = (q: string) => q.replace(/[,()%*\\]/g, ' ').trim();

export const PlantingPlanPage: React.FC = () => {
  const location = useLocation();
  const stored = useMemo(loadState, []);
  const [areaInput, setAreaInput] = useState(String(stored?.areaM2 ?? DEFAULT_AREA));
  const [species, setSpecies] = useState<PlanSpecies[]>(stored?.species ?? []);
  const [excluded, setExcluded] = useState<ExcludedPlant[]>(stored?.excluded ?? []);
  const [seed, setSeed] = useState(stored?.seed ?? 1);
  const [projectName, setProjectName] = useState<string | null>(stored?.projectName ?? null);
  const [projectCountry, setProjectCountry] = useState<string | null>(stored?.projectCountry ?? null);
  const { siteLocation } = useSelections();
  // Invasive warnings follow the imported project's site, otherwise the site of the current selection.
  const siteCountry = projectCountry ?? siteLocation?.countryCode ?? null;
  const invasive = (s: PlanSpecies) => !!siteCountry && isInvasiveIn({ invasive_countries: s.invasiveCountries }, siteCountry);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [showMature, setShowMature] = useState(true);
  const [showLinks, setShowLinks] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [showNumbers, setShowNumbers] = useState(false);
  const [highlight, setHighlight] = useState<number | null>(null);

  const areaM2 = useMemo(() => {
    const v = parseFloat(areaInput.replace(',', '.'));
    return Number.isFinite(v) && v > 0 ? Math.min(v, 500) : 0;
  }, [areaInput]);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ areaM2: areaM2 || DEFAULT_AREA, species, excluded, seed, projectName, projectCountry }));
    } catch {
      // ignore quota errors
    }
  }, [areaM2, species, excluded, seed, projectName, projectCountry]);

  // ── Import from a project ─────────────────────────────────────────────
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [zones, setZones] = useState<{ id: string; name: string }[]>([]);
  const [projectId, setProjectId] = useState('');
  const [zoneId, setZoneId] = useState('');
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState<string | null>(null);

  useEffect(() => {
    supabase.from('projects').select('id, name').order('updated_at', { ascending: false })
      .then(({ data }) => setProjects((data || []) as { id: string; name: string }[]));
  }, []);

  useEffect(() => {
    setZones([]);
    if (!projectId) return;
    supabase.from('project_zones').select('id, name').eq('project_id', projectId).order('display_order')
      .then(({ data }) => setZones((data || []) as { id: string; name: string }[]));
  }, [projectId]);

  const importFromProject = useCallback(async (pid: string, zid: string, replace: boolean) => {
    if (!pid) return;
    setImporting(true);
    setImportMessage(null);
    try {
      let query = supabase
        .from('user_selections')
        .select('plant_id, plant:plants_flat(*)')
        .not('plant_id', 'is', null)
        .is('parent_selection_id', null)
        .eq('project_id', pid);
      if (zid) query = query.eq('zone_id', zid);
      const { data, error } = await query;
      if (error) throw error;
      const rows = (data || [])
        .map(r => (r as unknown as { plant: Record<string, unknown> | null }).plant)
        .filter((p): p is Record<string, unknown> => !!p);
      const result = buildSpecies(rows);
      const { data: project } = await supabase.from('projects').select('*').eq('id', pid).maybeSingle();
      const zoneName = zid ? (await supabase.from('project_zones').select('name').eq('id', zid).maybeSingle()).data?.name : null;
      const name = [project?.name, zoneName].filter(Boolean).join(' – ') || null;
      if (replace || !projectName) {
        setProjectName(name);
        setProjectCountry((project?.location_country as string | null | undefined)?.toUpperCase() ?? null);
      }
      if (replace) {
        setSpecies(result.species);
        setExcluded(result.excluded);
      } else {
        setSpecies(prev => [...prev, ...result.species.filter(s => !prev.some(p => p.plantId === s.plantId))]);
        setExcluded(prev => [...prev, ...result.excluded.filter(e => !prev.some(p => p.plantId === e.plantId))]);
      }
      setHighlight(null);
      // Take the area from the selections page when the zone has one for the plant kinds in the plan.
      const areas = zid ? loadZoneAreas()[zid] : undefined;
      const zoneArea = areas ? (['perennial', 'grass', 'fern', 'succulent', 'shrub', 'ground_cover'] as const).reduce((sum, k) => sum + (areas[k] || 0), 0) : 0;
      if (zoneArea > 0) setAreaInput(String(zoneArea));
      setImportMessage(
        `${result.species.length} plant${result.species.length === 1 ? '' : 's'} imported` +
        (result.excluded.length ? `, ${result.excluded.length} skipped (not perennial, grass, fern, succulent or shrub)` : '') +
        (zoneArea > 0 ? `. Area taken from the zone: ${zoneArea} m²` : '') + '.',
      );
    } catch (e) {
      setImportMessage(`Import failed: ${(e as Error).message}`);
    }
    setImporting(false);
  }, []);

  // Opened from the selections page: import that project (and zone) once.
  const handoverDone = useRef(false);
  useEffect(() => {
    const h = (location.state as { plantingPlan?: PlantingPlanHandover } | null)?.plantingPlan;
    if (!h || handoverDone.current) return;
    handoverDone.current = true;
    setProjectId(h.projectId);
    setZoneId(h.zoneId || '');
    importFromProject(h.projectId, h.zoneId || '', true);
  }, [location.state, importFromProject]);

  // ── Search the catalog ────────────────────────────────────────────────
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<Record<string, unknown>[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchMessage, setSearchMessage] = useState<string | null>(null);

  useEffect(() => {
    const q = cleanQuery(search);
    if (q.length < 2) { setResults([]); return; }
    const timer = window.setTimeout(async () => {
      setSearching(true);
      const { data } = await supabase
        .from('plants_flat')
        .select('*')
        .or(`botanical_name.ilike.%${q}%,common_name_en.ilike.%${q}%,common_name_de.ilike.%${q}%`)
        .order('botanical_name')
        .limit(12);
      setResults(data || []);
      setSearching(false);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const addFromSearch = (row: Record<string, unknown>) => {
    if (species.some(s => s.plantId === Number(row.id))) {
      setSearchMessage(`${row.botanical_name} is already in the plan.`);
      return;
    }
    const added = addSpecies(species, row);
    if ('reason' in added) {
      setSearchMessage(`${added.botanicalName} skipped: ${added.reason.toLowerCase()}.`);
      return;
    }
    setSpecies(prev => [...prev, added]);
    setSearch('');
    setResults([]);
    setSearchMessage(null);
  };

  // ── Edit species ──────────────────────────────────────────────────────
  const update = (i: number, patch: Partial<PlanSpecies>) =>
    setSpecies(prev => prev.map((s, k) => (k === i ? { ...s, ...patch } : s)));
  const remove = (i: number) => {
    setSpecies(prev => prev.filter((_, k) => k !== i));
    setHighlight(null);
  };

  const calc = useMemo(() => calculatedQuantities(species, areaM2), [species, areaM2]);
  const counts = useMemo(() => quantities(species, areaM2), [species, areaM2]);

  // Display colours: the catalog colours, adjusted where two species would look alike.
  const colors = useMemo(() => distinctColors(species.map(s => s.color)), [species]);

  // ── Layout (debounced: large beds take a moment) ──────────────────────
  // The plan keeps the species list it was computed from: its plants refer to species by index,
  // so drawing it with a newer list (after "Clear all" or removing a plant) would mix them up.
  const [plan, setPlan] = useState<{ layout: PlantingLayout; species: PlanSpecies[]; colors: string[] } | null>(null);
  const [computing, setComputing] = useState(false);
  useEffect(() => {
    if (!areaM2 || !species.length) {
      setPlan(null);
      setComputing(false);
      return;
    }
    setComputing(true);
    const timer = window.setTimeout(() => {
      setPlan({ layout: generateLayout(species, counts, areaM2, seed), species, colors });
      setComputing(false);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [species, counts, colors, areaM2, seed]);
  const shownPlan = areaM2 && species.length ? plan : null;
  const layout = shownPlan?.layout ?? null;

  const bed = areaM2 ? makeBed(areaM2) : null;
  const totalPlants = counts.reduce((a, b) => a + b, 0);
  const estimatedCount = species.filter(s => s.catalogDensity == null && s.densityOverride == null).length;
  const fallbackColors = species.filter(s => s.colorIsFallback).length;

  const clearAll = () => {
    setProjectName(null);
    setProjectCountry(null);
    setSpecies([]);
    setExcluded([]);
    setHighlight(null);
    setImportMessage(null);
  };

  const inputClass = 'w-full rounded-md border border-gray-300 px-2 py-1 text-sm text-gray-900 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500';

  return (
    <div className="max-w-[1500px] mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-800 flex items-center gap-2">
          <Grid3x3 className="w-6 h-6 text-cyan-600" />
          Planting Plan
        </h1>
        <p className="mt-1 text-sm text-gray-500">
          Generate a planting scheme (perennials, grasses, ferns, succulents and shrubs) for a bed.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)]">
        {/* ── Left: inputs ── */}
        <div className="space-y-5 min-w-0">
          <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
            <label className="block text-sm font-semibold text-gray-800 mb-1" htmlFor="pp-area">Bed area</label>
            <div className="flex items-center gap-2">
              <input
                id="pp-area"
                type="number" min={0.5} max={500} step={0.5}
                value={areaInput}
                onChange={e => setAreaInput(e.target.value)}
                className="w-28 rounded-md border border-gray-300 px-3 py-2 text-gray-900 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
              />
              <span className="text-sm text-gray-600">m²</span>
              {bed && (
                <span className="ml-auto text-xs text-gray-500">
                  Drawn as {(bed.widthCm / 100).toFixed(1)} × {(bed.heightCm / 100).toFixed(1)} m
                </span>
              )}
            </div>
            {!areaM2 && <p className="mt-1 text-xs text-red-600">Enter an area greater than 0.</p>}
          </section>

          <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm space-y-3">
            <h2 className="text-sm font-semibold text-gray-800">Import from project</h2>
            <div className="grid grid-cols-2 gap-2">
              <select value={projectId} onChange={e => { setProjectId(e.target.value); setZoneId(''); }} className={inputClass} aria-label="Project">
                <option value="">Select project…</option>
                {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <select value={zoneId} onChange={e => setZoneId(e.target.value)} className={inputClass} disabled={!projectId} aria-label="Zone">
                <option value="">All zones</option>
                {zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
              </select>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => importFromProject(projectId, zoneId, true)}
                disabled={!projectId || importing}
                className="flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-cyan-700 disabled:opacity-50"
              >
                {importing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                Import
              </button>
              <button
                onClick={() => importFromProject(projectId, zoneId, false)}
                disabled={!projectId || importing}
                className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                Add to list
              </button>
            </div>
            {importMessage && <p className="text-xs text-gray-600">{importMessage}</p>}

            <div className="pt-2 border-t border-gray-100">
              <h2 className="text-sm font-semibold text-gray-800 mb-2">Add plant</h2>
              <div className="relative">
                <Search className="absolute left-2.5 top-2 w-4 h-4 text-gray-400" />
                <input
                  value={search}
                  onChange={e => { setSearch(e.target.value); setSearchMessage(null); }}
                  placeholder="Search botanical or common name…"
                  className={`${inputClass} pl-8 py-1.5`}
                />
                {searching && <Loader2 className="absolute right-2.5 top-2 w-4 h-4 animate-spin text-gray-400" />}
                {results.length > 0 && (
                  <ul className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
                    {results.map(r => (
                      <li key={String(r.id)}>
                        <button
                          onClick={() => addFromSearch(r)}
                          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-cyan-50"
                        >
                          <Plus className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                          <span className="italic text-gray-800 truncate">{String(r.botanical_name ?? '')}</span>
                          <span className="ml-auto text-xs text-gray-400 truncate">{String(r.common_name_en ?? r.common_name_de ?? '')}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {searchMessage && <p className="mt-1 text-xs text-amber-700">{searchMessage}</p>}
            </div>
          </section>

          <section className="rounded-xl border border-gray-200 bg-white shadow-sm">
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
              <h2 className="text-sm font-semibold text-gray-800">
                Plants <span className="font-normal text-gray-400">({species.length})</span>
              </h2>
              {species.length > 0 && (
                <button onClick={clearAll} className="text-xs text-gray-500 hover:text-red-600">Clear all</button>
              )}
            </div>
            {species.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-gray-400">
                Import a project or add plants to start.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="text-left text-gray-500">
                    <tr>
                      <th className="px-3 py-2 font-medium">Plant</th>
                      <th className="px-1 py-2 font-medium">Role</th>
                      <th className="px-1 py-2 font-medium" title="Plants per m²">/m²</th>
                      <th className="px-1 py-2 font-medium">Pot</th>
                      <th className="px-1 py-2 font-medium">Qty</th>
                      <th className="px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {species.map((s, i) => (
                      <tr
                        key={s.plantId}
                        className={`border-t border-gray-100 ${highlight === i ? 'bg-cyan-50' : ''}`}
                      >
                        <td className="px-3 py-1.5">
                          <button
                            onClick={() => setHighlight(highlight === i ? null : i)}
                            className="flex items-center gap-2 text-left"
                            title="Highlight in the plan"
                          >
                            <span
                              className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-black/10 text-[9px] font-semibold"
                              style={{ backgroundColor: colors[i], color: textColorOn(colors[i]) }}
                            >
                              {showNumbers ? i + 1 : ''}
                            </span>
                            <span className="italic text-gray-800 leading-tight">{s.botanicalName}</span>
                            {invasive(s) && siteCountry && (
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-600" aria-label={invasiveLabel(siteCountry)} />
                            )}
                          </button>
                        </td>
                        <td className="px-1 py-1.5">
                          <select
                            value={s.role}
                            onChange={e => update(i, { role: e.target.value as PlantRole })}
                            className="rounded border border-gray-200 px-1 py-0.5 text-xs text-gray-800"
                            aria-label={`Role of ${s.botanicalName}`}
                          >
                            {ROLES.map(r => <option key={r} value={r}>{r}</option>)}
                          </select>
                        </td>
                        <td className="px-1 py-1.5">
                          <input
                            type="number" min={0.5} step={0.5}
                            value={s.densityOverride ?? s.catalogDensity ?? ''}
                            placeholder={`~${s.estimatedDensity}`}
                            onChange={e => {
                              const v = parseFloat(e.target.value);
                              update(i, { densityOverride: Number.isFinite(v) && v > 0 ? v : null });
                            }}
                            title={s.catalogDensity == null && s.densityOverride == null ? 'Estimated – no value in the catalog yet' : 'Plants per m²'}
                            className={`w-14 rounded border px-1 py-0.5 text-xs ${s.catalogDensity == null && s.densityOverride == null ? 'border-amber-300 bg-amber-50' : 'border-gray-200'}`}
                            aria-label={`Plants per m² for ${s.botanicalName}`}
                          />
                        </td>
                        <td className="px-1 py-1.5">
                          <select
                            value={s.potSize}
                            onChange={e => update(i, { potSize: e.target.value as PotSize })}
                            className="rounded border border-gray-200 px-1 py-0.5 text-xs text-gray-800"
                            aria-label={`Pot size of ${s.botanicalName}`}
                          >
                            {POT_SIZES.map(p => <option key={p} value={p}>{p}</option>)}
                          </select>
                        </td>
                        <td className="px-1 py-1.5">
                          <input
                            type="number" min={0} step={1}
                            value={s.quantityOverride ?? ''}
                            placeholder={String(calc[i] ?? '')}
                            onChange={e => {
                              const v = parseInt(e.target.value, 10);
                              update(i, { quantityOverride: Number.isFinite(v) && v >= 0 ? v : null });
                            }}
                            title="Calculated from area and plants per m². Type a number to override."
                            className="w-14 rounded border border-gray-200 px-1 py-0.5 text-xs"
                            aria-label={`Quantity of ${s.botanicalName}`}
                          />
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          <button onClick={() => remove(i)} className="text-gray-300 hover:text-red-600" aria-label={`Remove ${s.botanicalName}`}>
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {(estimatedCount > 0 || fallbackColors > 0 || excluded.length > 0 || (!!siteCountry && species.some(invasive))) && (
              <div className="space-y-1.5 border-t border-gray-100 px-4 py-3 text-xs text-gray-600">
                {estimatedCount > 0 && (
                  <p className="flex gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-500" />
                    {estimatedCount} plant{estimatedCount === 1 ? '' : 's'} without “Plants per m²” in the catalog: using an estimate from role and size (highlighted).
                  </p>
                )}
                {siteCountry && species.some(invasive) && (
                  <p className="flex gap-1.5 text-red-700">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    {invasiveLabel(siteCountry)}: {species.filter(invasive).map(s => s.botanicalName).join(', ')}.
                  </p>
                )}
                {fallbackColors > 0 && (
                  <p className="flex gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-500" />
                    {fallbackColors} plant{fallbackColors === 1 ? '' : 's'} without a flower colour in the catalog: shown in grey-lilac.
                  </p>
                )}
                {excluded.length > 0 && (
                  <details>
                    <summary className="cursor-pointer">{excluded.length} plant{excluded.length === 1 ? '' : 's'} not included (not perennial, grass, fern, succulent or shrub)</summary>
                    <ul className="mt-1 ml-4 list-disc text-gray-500">
                      {excluded.map(e => <li key={e.plantId} className="italic">{e.botanicalName}</li>)}
                    </ul>
                  </details>
                )}
              </div>
            )}
          </section>
        </div>

        {/* ── Right: plan ── */}
        <div className="space-y-4 min-w-0">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-sm">
            <button
              onClick={() => setSeed(s => s + 1)}
              disabled={!layout}
              className="flex items-center gap-1.5 rounded-lg bg-cyan-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-cyan-700 disabled:opacity-50"
            >
              <Shuffle className="w-4 h-4" />
              Reshuffle
            </button>
            <button
              onClick={async () => {
                if (!shownPlan) return;
                setExporting(true);
                setExportError(null);
                try {
                  await exportPlantingPlanPdf({
                    projectName,
                    siteCountry,
                    areaM2,
                    species: shownPlan.species,
                    colors: shownPlan.colors,
                    counts: quantities(shownPlan.species, areaM2),
                    layout: shownPlan.layout,
                    showMature,
                    showLinks,
                    showGrid,
                    showNumbers,
                  });
                } catch (e) {
                  setExportError(`PDF export failed: ${(e as Error).message}`);
                }
                setExporting(false);
              }}
              disabled={!shownPlan || computing || exporting}
              className="flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}
              Export PDF
            </button>
            {[
              ['Mature size', showMature, setShowMature],
              ['Lines', showLinks, setShowLinks],
              ['Grid', showGrid, setShowGrid],
              ['Numbers', showNumbers, setShowNumbers],
            ].map(([label, value, set]) => (
              <label key={label as string} className="flex items-center gap-1.5 text-sm text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={value as boolean}
                  onChange={e => (set as (v: boolean) => void)(e.target.checked)}
                  className="rounded border-gray-300 text-cyan-600 focus:ring-cyan-500"
                />
                {label as string}
              </label>
            ))}
            {layout && (
              <span className="ml-auto text-xs text-gray-500">
                {totalPlants} plants · {(totalPlants / areaM2).toFixed(1)} per m²
                {layout.conflicts.length > 0 && (
                  <span className="ml-2 text-red-600">· {layout.conflicts.length} spacing conflict{layout.conflicts.length === 1 ? '' : 's'}</span>
                )}
              </span>
            )}
            {exportError && <span className="w-full text-xs text-red-600">{exportError}</span>}
          </div>

          <div className="relative rounded-xl border border-gray-200 bg-white p-2 shadow-sm">
            {shownPlan ? (
              <PlanView
                species={shownPlan.species}
                colors={shownPlan.colors}
                layout={shownPlan.layout}
                showMature={showMature}
                showLinks={showLinks}
                showGrid={showGrid}
                showNumbers={showNumbers}
                highlight={highlight}
                onSelectSpecies={setHighlight}
              />
            ) : (
              <div className="flex h-80 items-center justify-center text-sm text-gray-400">
                {species.length ? 'Enter the bed area to generate the plan.' : 'Add plants to generate the plan.'}
              </div>
            )}
            {computing && (
              <div className="absolute inset-0 flex items-center justify-center bg-white/60">
                <Loader2 className="w-6 h-6 animate-spin text-cyan-600" />
              </div>
            )}
          </div>

          {layout && (
            <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
              <h2 className="mb-3 text-sm font-semibold text-gray-800">Legend</h2>
              <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
                {ROLES.map(role => {
                  const members = species.map((s, i) => ({ s, i })).filter(({ s }) => s.role === role);
                  if (!members.length) return null;
                  return (
                    <div key={role}>
                      <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">{role}</h3>
                      <ul className="space-y-1">
                        {members.map(({ s, i }) => (
                          <li key={s.plantId}>
                            <button
                              onClick={() => setHighlight(highlight === i ? null : i)}
                              className={`flex w-full items-center gap-2 rounded px-1 text-left text-xs ${highlight === i ? 'bg-cyan-50' : 'hover:bg-gray-50'}`}
                            >
                              <span
                                className="relative inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full ring-1 ring-black/10 text-[10px] font-semibold"
                                style={{ backgroundColor: colors[i], color: textColorOn(colors[i]) }}
                              >
                                {showNumbers ? i + 1 : <span className="h-1.5 w-1.5 rounded-full bg-gray-900" />}
                              </span>
                              <span className="italic text-gray-800 truncate">{s.botanicalName}</span>
                              {invasive(s) && siteCountry && <InvasiveBadge compact country={siteCountry} className="shrink-0" />}
                              <span className="ml-auto shrink-0 text-gray-500">
                                {counts[i]} × {s.potSize}
                                {role !== 'Free Floaters' && ` · Ø ${Math.round(matureDiameter(s))} cm`}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
              <p className="mt-3 text-xs text-gray-400">
                Coloured circle: pot size · dashed circle: mature size (from plants per m²) · lines connect plants of the same group · 10 cm grid, 10 cm margin. Click a plant to highlight its species.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
