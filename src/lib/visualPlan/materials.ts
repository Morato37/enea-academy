// Materials (textures) of the visual plan and the default mapping from
// AutoCAD layer names (as exported into the PDF) to those materials.

export type MaterialKey =
  | 'lawn'
  | 'lawnLush'
  | 'moss'
  | 'water'
  | 'pool'
  | 'meadow'
  | 'soil'
  | 'bark'
  | 'marl'
  | 'sand'
  | 'gravelLawn'
  | 'reeds'
  | 'perennials'
  | 'flowers'
  | 'hydrangeaGreen'
  | 'hydrangeaPink'
  | 'hydrangeaRed'
  | 'hydrangeaMixed'
  | 'hydrangeaLilac'
  | 'roses'
  | 'rhododendron'
  | 'oleander'
  | 'ferns'
  | 'thymeBloom'
  | 'thyme'
  | 'groundcover'
  | 'ivy'
  | 'greenRoof'
  | 'lavender'
  | 'catmint'
  | 'pennisetum'
  | 'hakonechloa'
  | 'miscanthus'
  | 'calamagrostis'
  | 'carex'
  | 'paving'
  | 'gravelWhite'
  | 'gravelGrey'
  | 'asphalt'
  | 'concrete'
  | 'slabs'
  | 'slabsLight'
  | 'concretePavers'
  | 'sandstone'
  | 'tiles'
  | 'pavers'
  | 'wildStone'
  | 'stonePaving'
  | 'cobbles'
  | 'granite'
  | 'pebbles'
  | 'quarryStone'
  | 'dryStone'
  | 'polygonal'
  | 'crazyPaving'
  | 'limestone'
  | 'wood'
  | 'woodGrey'
  | 'woodLight'
  | 'douglas'
  | 'stones'
  | 'hedge'
  | 'taxus'
  | 'beech'
  | 'building'
  | 'treesExisting'
  | 'trees'
  | 'shrubs'
  | 'lines';

/**
 * How a layer's drawing turns into an area:
 *  - hatch:   hatch strokes/dots are bridged into a solid area
 *  - outline: closed outlines are filled
 *  - small:   only small closed outlines are filled (stepping stones)
 *  - fill:    take the drawing as it is (solid fills)
 *  - objects: every circle is one plant – a top-view cutout is placed there
 */
export type LayerMode = 'hatch' | 'outline' | 'small' | 'fill' | 'objects';

/** Catalogue sections, in the order the material picker shows them. */
export type MaterialGroup =
  | 'ground' | 'water' | 'paving' | 'wood' | 'soil' | 'planting' | 'grasses' | 'hedges' | 'building' | 'plants' | 'lines';

export const GROUP_LABELS: Record<MaterialGroup, string> = {
  ground: 'Lawn & meadow',
  water: 'Water',
  paving: 'Paving & gravel',
  wood: 'Decking',
  soil: 'Soil & mulch',
  planting: 'Planting',
  grasses: 'Grasses',
  hedges: 'Hedges',
  building: 'Buildings',
  plants: 'Trees & shrubs',
  lines: 'Lines',
};

export interface MaterialDef {
  key: MaterialKey;
  label: string;
  group: MaterialGroup;
  /** Swatch colour for the UI legend. */
  swatch: string;
  /** Real-world width (metres) of one texture tile; default 4. */
  tileM?: number;
  /** Placeholder painter to use when the texture file is missing. */
  fallback?: MaterialKey;
  /** Soft cast shadow, falling up and to the left (sizes in metres). */
  shadow?: { offset: number; blur: number; alpha: number };
  /** Darken towards the edge, gives tree crowns volume (PDF points). */
  edgeShade?: { radius: number; alpha: number; color?: [number, number, number] };
  /** Draw the original linework on top (e.g. walls of the building). */
  keepLines?: number;
  /** Large-scale light/dark variation so big areas don't look flat. */
  variation?: number;
  /** Organic texture: lay a rotated second copy over it to hide the tile grid. */
  breakRepeat?: boolean;
  defaultMode: LayerMode;
}

const HEDGE_LOOK = { shadow: { offset: 0.9, blur: 0.8, alpha: 0.3 }, edgeShade: { radius: 3, alpha: 0.25 } };
const plant = (key: MaterialKey, label: string, swatch: string, group: MaterialGroup = 'planting', tileM = 4): MaterialDef =>
  ({ key, label, group, swatch, tileM, variation: 0.06, fallback: 'perennials', defaultMode: 'hatch' });
const hard = (key: MaterialKey, label: string, swatch: string, tileM: number, fallback: MaterialKey = 'paving', group: MaterialGroup = 'paving'): MaterialDef =>
  ({ key, label, group, swatch, tileM, fallback, defaultMode: 'hatch' });

/** Bottom-to-top paint order. */
export const MATERIALS: MaterialDef[] = [
  { key: 'lawn', group: 'ground', breakRepeat: true, label: 'Lawn', swatch: '#86b25a', tileM: 12, variation: 0.16, defaultMode: 'hatch' },
  { key: 'water', group: 'water', breakRepeat: true, label: 'Water / lake', swatch: '#bcd5e2', tileM: 15, defaultMode: 'fill' },
  {
    key: 'pool', group: 'water', breakRepeat: true, label: 'Pool', swatch: '#a8d2e4', tileM: 5, fallback: 'water', defaultMode: 'outline',
    edgeShade: { radius: 4, alpha: 0.45, color: [40, 70, 85] },
  },
  { key: 'lawnLush', group: 'ground', breakRepeat: true, label: 'Lawn, lush', swatch: '#7aa43e', tileM: 12, variation: 0.14, fallback: 'lawn', defaultMode: 'hatch' },
  { key: 'meadow', group: 'ground', breakRepeat: true, label: 'Wildflower meadow', swatch: '#9cc46a', tileM: 7, variation: 0.1, defaultMode: 'hatch' },
  { key: 'moss', group: 'ground', breakRepeat: true, label: 'Moss / shade lawn', swatch: '#6e8a3a', tileM: 6, variation: 0.1, fallback: 'lawn', defaultMode: 'hatch' },
  hard('soil', 'Soil', '#7a6e66', 4, 'paving', 'soil'),
  hard('bark', 'Bark mulch', '#6b6259', 3, 'paving', 'soil'),
  hard('marl', 'Marl / hoggin', '#8c7a6e', 4, 'paving', 'soil'),
  hard('sand', 'Sand', '#d6c4a0', 4, 'paving', 'soil'),
  hard('gravelLawn', 'Stabilised gravel, light', '#dcd8ce', 3, 'paving', 'soil'),
  { key: 'reeds', group: 'planting', label: 'Reeds', swatch: '#9aa86a', tileM: 4, defaultMode: 'outline' },
  { key: 'perennials', group: 'planting', breakRepeat: true, label: 'Perennials & grasses', swatch: '#6e9650', tileM: 4, variation: 0.08, defaultMode: 'hatch' },
  { key: 'flowers', group: 'planting', label: 'Flowering perennials', swatch: '#8fa874', tileM: 10, variation: 0.06, fallback: 'perennials', defaultMode: 'hatch' },
  plant('hydrangeaGreen', 'Hydrangea (foliage)', '#8cc05a'),
  plant('hydrangeaPink', 'Hydrangea, pink', '#c070c8'),
  plant('hydrangeaRed', 'Hydrangea, red', '#b04a80'),
  plant('hydrangeaMixed', 'Hydrangea, mixed', '#6f8a5c'),
  plant('hydrangeaLilac', 'Hydrangea, lilac', '#a08aa0'),
  plant('roses', 'Roses, white', '#8aa878'),
  plant('rhododendron', 'Rhododendron', '#b05a70'),
  plant('oleander', 'Oleander', '#8a8a78'),
  plant('ferns', 'Ferns', '#6e9a3c', 'planting', 3),
  plant('thymeBloom', 'Thyme, flowering', '#7a4ac0', 'planting', 3),
  plant('thyme', 'Thyme', '#8a7a78', 'planting', 3),
  plant('groundcover', 'Ground cover, mixed', '#3e7a30'),
  plant('ivy', 'Ivy / dark ground cover', '#3a5028'),
  plant('greenRoof', 'Green roof / sedum', '#86a860'),
  plant('lavender', 'Lavender', '#7a6ac0', 'planting', 2),
  plant('catmint', 'Catmint (Nepeta)', '#88a84a'),
  plant('pennisetum', 'Pennisetum', '#5a9a30', 'grasses'),
  plant('hakonechloa', 'Hakonechloa', '#6ab030', 'grasses'),
  plant('miscanthus', 'Miscanthus / Stipa', '#7ab040', 'grasses'),
  plant('calamagrostis', 'Calamagrostis', '#9aba78', 'grasses'),
  plant('carex', 'Carex / fine grass', '#5aa030', 'grasses', 3),
  { key: 'paving', group: 'paving', breakRepeat: true, label: 'Gravel, light grey', swatch: '#a5a39d', tileM: 3, defaultMode: 'hatch' },
  hard('gravelWhite', 'Gravel, white', '#e2e0da', 2),
  hard('gravelGrey', 'Gravel, grey', '#a8a6a0', 3),
  hard('asphalt', 'Asphalt', '#c8d4cc', 4),
  hard('concrete', 'Concrete, smooth', '#b4b6ba', 4, 'slabs'),
  { key: 'slabs', group: 'paving', label: 'Stone slabs', swatch: '#d8d6d0', tileM: 3, defaultMode: 'hatch' },
  hard('slabsLight', 'Concrete slabs, light', '#dfe8ee', 4, 'slabs'),
  hard('concretePavers', 'Concrete pavers, grey', '#c4c4c4', 4, 'slabs'),
  hard('sandstone', 'Sandstone slabs', '#e2e0d2', 4, 'slabs'),
  hard('tiles', 'Tiles, light', '#e6e6e4', 5, 'slabs'),
  { key: 'pavers', group: 'paving', label: 'Stone pavers, stretcher bond', swatch: '#e9e9e7', tileM: 3.56, fallback: 'slabs', defaultMode: 'hatch' },
  hard('wildStone', 'Natural stone setts', '#9aa6aa', 3),
  hard('stonePaving', 'Stone paving', '#9aa4a8', 3),
  hard('cobbles', 'Cobblestones', '#9a9a98', 3),
  hard('granite', 'Granite setts', '#8e8e8c', 1.3),
  hard('pebbles', 'Pebble paving', '#c4c0bc', 2),
  hard('quarryStone', 'Quarry stone, grey', '#a0a2a4', 3),
  hard('dryStone', 'Dry stone, rustic', '#bca88c', 3),
  hard('polygonal', 'Crazy paving, grey', '#9eb0b0', 4, 'slabs'),
  hard('crazyPaving', 'Crazy paving, concrete', '#cfcfcc', 1.05, 'slabs'),
  hard('limestone', 'Limestone slabs', '#ddd6cc', 2.58, 'slabs'),
  { key: 'wood', group: 'wood', label: 'Wood deck', swatch: '#b08a62', tileM: 2.5, defaultMode: 'outline' },
  hard('woodGrey', 'Wood deck, grey', '#a8a098', 3, 'wood', 'wood'),
  hard('woodLight', 'Wood deck, light', '#b8a48c', 3, 'wood', 'wood'),
  hard('douglas', 'Douglas fir boards', '#e4dccf', 0.84, 'wood', 'wood'),
  {
    key: 'stones', group: 'paving', label: 'Stepping stones / natural stone', swatch: '#ebe9e3', tileM: 3, defaultMode: 'small',
    shadow: { offset: 0.12, blur: 0.12, alpha: 0.3 },
  },
  { key: 'hedge', group: 'hedges', label: 'Hedge', swatch: '#3f6a2e', tileM: 3, defaultMode: 'hatch', ...HEDGE_LOOK },
  { key: 'taxus', group: 'hedges', label: 'Yew hedge (Taxus)', swatch: '#2f6a1e', tileM: 3, fallback: 'hedge', defaultMode: 'hatch', ...HEDGE_LOOK },
  { key: 'beech', group: 'hedges', label: 'Beech hedge (Fagus)', swatch: '#3a8a20', tileM: 3, fallback: 'hedge', defaultMode: 'hatch', ...HEDGE_LOOK },
  {
    key: 'building', group: 'building', label: 'Building', swatch: '#f6f6f3', defaultMode: 'outline',
    // White with a soft grey glow along the walls, like a rendered roof plan.
    shadow: { offset: 1.2, blur: 1.0, alpha: 0.22 }, keepLines: 0.4,
    edgeShade: { radius: 12, alpha: 0.45, color: [150, 152, 148] },
  },
  {
    key: 'treesExisting', group: 'plants', label: 'Trees (existing)', swatch: '#6f8f55', defaultMode: 'objects',
    shadow: { offset: 1.2, blur: 1.0, alpha: 0.35 }, edgeShade: { radius: 6, alpha: 0.35 },
  },
  {
    key: 'shrubs', group: 'plants', label: 'Shrubs', swatch: '#4f7a3a', defaultMode: 'objects',
    shadow: { offset: 0.6, blur: 0.5, alpha: 0.3 }, edgeShade: { radius: 3, alpha: 0.3 },
  },
  {
    key: 'trees', group: 'plants', label: 'Trees (new)', swatch: '#5d8a3e', defaultMode: 'objects',
    shadow: { offset: 1.2, blur: 1.0, alpha: 0.35 }, edgeShade: { radius: 6, alpha: 0.35 },
  },
  { key: 'lines', group: 'lines', label: 'Lines (walls, edges)', swatch: '#6b6b66', defaultMode: 'fill' },
];

export const MATERIAL_BY_KEY = new Map(MATERIALS.map(m => [m.key, m]));

/** Keys of all materials in a catalogue section. */
export const materialsIn = (...groups: MaterialGroup[]): MaterialKey[] =>
  MATERIALS.filter(m => groups.includes(m.group)).map(m => m.key);

export interface LayerAssignment {
  material: MaterialKey | 'ignore';
  mode: LayerMode;
}

interface LayerRule {
  match: RegExp;
  material: MaterialKey | 'ignore';
  mode?: LayerMode;
}

// First matching rule wins. Matched against the layer name without the
// AutoCAD xref prefix (the part after the last "|"), so the rules work for
// every project that follows the Enea layer standard.
const RULES: LayerRule[] = [
  // ── Enea numbered standard "NNN.NN_L_GRP_Name[_H]" (e.g. 410.00_L_EHL_Gravel_H)
  // The three-letter group says what it is; "_H" marks the hatch layer.
  { match: /^\d{3}\.\d{1,3}_[LA]_(TXT|LAY|HEI|SER|CAD|XRE|OBJ|HEL)_|_SPE_(rootball|trunk)|_PLE_removing|trunk|rhizome|hidden|wisteria|climbing|_PMD_(?!facade)/i, material: 'ignore' },
  { match: /^\d{3}\.\d{1,3}_L_SPE_/i, material: 'trees', mode: 'objects' },
  { match: /^\d{3}\.\d{1,3}_L_PLE_|^\d{3}\.\d{1,3}_L_exist\w* trees/i, material: 'treesExisting', mode: 'objects' },
  { match: /^\d{3}\.\d{1,3}_L_(SHR|EXI)_.*(ball|kugel|buxus)/i, material: 'shrubs', mode: 'objects' },
  { match: /^\d{3}\.\d{1,3}_L_(SHR|EXI)_.*(fagus|buche).*_H$/i, material: 'beech', mode: 'hatch' },
    { match: /^\d{3}\.\d{1,3}_L_(SHR|EXI)_.*(fagus|buche)/i, material: 'beech', mode: 'outline' },
  { match: /^\d{3}\.\d{1,3}_L_(SHR|EXI)_.*(taxus|eibe).*_H$/i, material: 'taxus', mode: 'hatch' },
  { match: /^\d{3}\.\d{1,3}_L_(SHR|EXI)_.*(taxus|eibe)/i, material: 'taxus', mode: 'outline' },
  { match: /^\d{3}\.\d{1,3}_L_(SHR|EXI)_.*hedge.*_H$|^\d{3}\.\d{1,3}_L_BAM_.*_H$/i, material: 'hedge', mode: 'hatch' },
  { match: /^\d{3}\.\d{1,3}_L_(SHR|EXI)_.*hedge|^\d{3}\.\d{1,3}_L_BAM_/i, material: 'hedge', mode: 'outline' },
  { match: /^\d{3}\.\d{1,3}_L_(PSS|LAW)_.*_H$|^\d{3}\.\d{1,3}_L_.*(rasen|lawn|turf).*_H$/i, material: 'lawn', mode: 'hatch' },
  { match: /^\d{3}\.\d{1,3}_L_(PSS|LAW)_|^\d{3}\.\d{1,3}_L_.*(rasen|lawn|turf)/i, material: 'lawn', mode: 'outline' },
  { match: /^(85\d|86\d)\.\d{1,3}_L_.*_H$|^\d{3}\.\d{1,3}_L_(SHR|PEP|GRA)_.*_H$|^\d{3}\.\d{1,3}_L_EXI_.*soft.*_H$/i, material: 'flowers', mode: 'hatch' },
  { match: /^(85\d|86\d)\.\d{1,3}_L_|^\d{3}\.\d{1,3}_L_(SHR|PEP|GRA)_|^\d{3}\.\d{1,3}_L_EXI_.*soft/i, material: 'flowers', mode: 'outline' },
  { match: /^\d{3}\.\d{1,3}_L_(WSP|WPF)_/i, material: 'pool', mode: 'outline' },
  { match: /^\d{3}\.\d{1,3}_L_(EHL|EXI|PMD)_.*(gravel|kies|ghiaia|asphalt).*_H$/i, material: 'paving', mode: 'hatch' },
  { match: /^\d{3}\.\d{1,3}_L_(EHL|EXI|PMD)_.*(gravel|kies|ghiaia|asphalt)/i, material: 'paving', mode: 'outline' },
  { match: /^\d{3}\.\d{1,3}_L_(EHL|EXI)_.*(wood|deck|holz|bridge)/i, material: 'wood', mode: 'outline' },
  { match: /^\d{3}\.\d{1,3}_L_EHL_.*stone.?pavers?.*_H$/i, material: 'pavers', mode: 'hatch' },
  { match: /^\d{3}\.\d{1,3}_L_EHL_.*stone.?pavers?/i, material: 'pavers', mode: 'outline' },
  { match: /^\d{3}\.\d{1,3}_L_(EHL|EXI)_.*(paver|paving|stone|platten|pietra|slab).*_H$|^\d{3}\.\d{1,3}_L_(EHL|EXI)_.*(paver|paving|stone|platten|pietra|slab) ?H$/i, material: 'slabs', mode: 'hatch' },
  { match: /^\d{3}\.\d{1,3}_L_(EHL|EXI)_.*(paver|paving|stone|platten|pietra|slab)/i, material: 'slabs', mode: 'outline' },
  { match: /^\d{3}\.\d{1,3}_A_ARC_(Building|Architecture$)/i, material: 'building', mode: 'outline' },
  { match: /^\d{3}\.\d{1,3}_(L_(WST|STR|EHL)_|L_EXI_.*(wall|stair)|A_ARC_Architecture)/i, material: 'lines', mode: 'fill' },
  { match: /^\d{3}\.\d{1,3}_[LA]_/i, material: 'ignore' },

  // Architect's plan referenced into the landscape plan ("PDF2_AC_Bestand")
  { match: /^pdf\d*_ac_(bestand|geb[äa]ude|gebaeude|building)/i, material: 'building', mode: 'outline' },
  { match: /^pdf\d*_ac_(t[üu]eren|t[üu]ren|fenster|treppen)/i, material: 'lines', mode: 'fill' },

  // Annotation, cadastre, technical infrastructure, construction lines
  { match: /beschriftung|^t_|titleblock|frame|^0$|h[öo]hen|gef[äa]lle|leitung|sicker|sp[üu]lstutzen|schacht|schlitzrinne|fassadenschutz|projektgrenze|grenzabstand|gew[äa]sserraum|uebergang|übergang|\(nfa\)|tree-cntr|trnk|-shad|vehc|furn|ausstattung|topf|site-blks|zaun|t[üu]r$/i, material: 'ignore' },
  { match: /^\d{3,}$/, material: 'ignore' }, // cadastre parcel numbers

  // Vegetation
  { match: /patt-lawn|^prato/i, material: 'lawn', mode: 'hatch' },
  { match: /patt-turf|blumenrasen|wiese|meadow|prato fiorito/i, material: 'meadow', mode: 'hatch' },
  { match: /buffer|protected|annot|labl|-anno-/i, material: 'ignore' },
  { match: /exist\w* trees?|trees? to be preserved|keeping.?tree|^v - (pino|altri alberi)|alberi esistenti/i, material: 'treesExisting', mode: 'objects' },
  { match: /new trees?|^lp-tree$|alber[oi]/i, material: 'trees', mode: 'objects' },
  { match: /^lk-shrb-exst-\d+m/i, material: 'shrubs', mode: 'objects' },
  { match: /mix west|mix ost|staudenmix/i, material: 'meadow', mode: 'outline' },
  { match: /schilf/i, material: 'reeds', mode: 'outline' },
  { match: /patt-shar/i, material: 'hedge', mode: 'hatch' },
  { match: /eibenhecke|taxus.?(hecke|hedge)|(hecke|hedge).?taxus/i, material: 'taxus', mode: 'outline' },
  { match: /buchenhecke|fagus.?(hecke|hedge)|(hecke|hedge).?fagus/i, material: 'beech', mode: 'outline' },
  { match: /hecke|hedge|siepe|shar-brdr/i, material: 'hedge', mode: 'outline' },
  { match: /patt-grnd/i, material: 'perennials', mode: 'hatch' },
  { match: /grnd-edge|stauden|gr[äa]ser|hortensie|beet/i, material: 'perennials', mode: 'outline' },
  { match: /b[äa]ume hatch/i, material: 'trees', mode: 'objects' },
  { match: /b[äa]ume bestand|baum.*bestand|bestand.*baum|tree-exst/i, material: 'treesExisting', mode: 'objects' },
  { match: /shrb-cano|shrb-\d+m|str[äa]ucher/i, material: 'shrubs', mode: 'objects' },
  { match: /tree-\d+m|b[äa]ume|baum/i, material: 'trees', mode: 'objects' },
  { match: /rasen|lawn/i, material: 'lawn', mode: 'hatch' },

  // Water
  { match: /pool|piscina|schwimmbad|swimming|wasserbecken|bassin/i, material: 'pool', mode: 'outline' },
  { match: /^lb_|z[üu]richsee|teich|pond|lago|see$/i, material: 'water', mode: 'fill' },

  // Hard surfaces & building
  { match: /infrastruktur|geb[äa]udelinien|dach[üu]berstand|steinrandabschluss|mauer|brdr-nplt|^muri$|muretti/i, material: 'lines', mode: 'fill' },
  { match: /geb[äa]ude/i, material: 'building', mode: 'outline' },
  { match: /holzdeck|holz/i, material: 'wood', mode: 'outline' },
  { match: /hartfl[äa]chen_stein$|tritt|schritt/i, material: 'stones', mode: 'small' },
  { match: /platten/i, material: 'slabs', mode: 'hatch' },
  { match: /l-patt-\d+m|hatch bestand|pfl[äa]ster|kies|chauss|ghiaia|gravel/i, material: 'paving', mode: 'hatch' },
];

/** Layer name without the xref prefix ("25301018_PEJ_A_Erdgeschoss|A_Holz" → "A_Holz"). */
export const shortLayerName = (name: string): string => {
  const i = name.lastIndexOf('|');
  return (i >= 0 ? name.slice(i + 1) : name).trim();
};

/** Hatch layers of the numbered standard end in "_H". */
const NUMBERED_HATCH = /^\d{3}\.\d{1,3}_[LA]_.*[_ ]H$/i;

export const defaultAssignment = (layerName: string): LayerAssignment => {
  const short = shortLayerName(layerName);
  for (const rule of RULES) {
    if (rule.match.test(short)) {
      let mode = rule.mode ?? (rule.material === 'ignore' ? 'fill' : MATERIAL_BY_KEY.get(rule.material)!.defaultMode);
      if (mode === 'outline' && NUMBERED_HATCH.test(short)) mode = 'hatch';
      return { material: rule.material, mode };
    }
  }
  return { material: 'ignore', mode: 'fill' };
};

// ── User overrides (per browser, keyed by short layer name) ─────────────────
const STORAGE_KEY = 'enea.visualPlan.layerMapping.v2';

export const loadOverrides = (): Record<string, LayerAssignment> => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

export const saveOverrides = (overrides: Record<string, LayerAssignment>): void => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
  } catch {
    /* storage unavailable – mapping just isn't remembered */
  }
};

export const resolveAssignment = (
  layerName: string,
  overrides: Record<string, LayerAssignment>,
): LayerAssignment => overrides[shortLayerName(layerName)] ?? defaultAssignment(layerName);
