// Materials (textures) of the visual plan and the default mapping from
// AutoCAD layer names (as exported into the PDF) to those materials.

export type MaterialKey =
  | 'lawn'
  | 'water'
  | 'pool'
  | 'meadow'
  | 'reeds'
  | 'perennials'
  | 'flowers'
  | 'paving'
  | 'slabs'
  | 'pavers'
  | 'wood'
  | 'stones'
  | 'hedge'
  | 'taxus'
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

export interface MaterialDef {
  key: MaterialKey;
  label: string;
  /** Swatch colour for the UI legend. */
  swatch: string;
  /** Drop shadow towards bottom-right (sizes in PDF points). */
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

/** Bottom-to-top paint order. */
export const MATERIALS: MaterialDef[] = [
  { key: 'lawn', breakRepeat: true, label: 'Rasen (Grundfläche)', swatch: '#86b25a', variation: 0.16, defaultMode: 'hatch' },
  { key: 'water', breakRepeat: true, label: 'Wasser / See', swatch: '#bcd5e2', defaultMode: 'fill' },
  {
    key: 'pool', breakRepeat: true, label: 'Pool', swatch: '#a8d2e4', defaultMode: 'outline',
    edgeShade: { radius: 4, alpha: 0.45, color: [40, 70, 85] },
  },
  { key: 'meadow', breakRepeat: true, label: 'Blumenwiese', swatch: '#9cc46a', variation: 0.1, defaultMode: 'hatch' },
  { key: 'reeds', label: 'Schilf', swatch: '#9aa86a', defaultMode: 'outline' },
  { key: 'perennials', label: 'Stauden & Gräser', swatch: '#6e9650', variation: 0.08, defaultMode: 'hatch' },
  { key: 'flowers', label: 'Blühstauden (Blumenhecke)', swatch: '#8fa874', variation: 0.06, defaultMode: 'hatch' },
  { key: 'paving', breakRepeat: true, label: 'Pflästerung', swatch: '#a5a39d', defaultMode: 'hatch' },
  { key: 'slabs', label: 'Plattenbelag', swatch: '#d8d6d0', defaultMode: 'hatch' },
  { key: 'pavers', label: 'Steinplatten im Verband', swatch: '#e9e9e7', defaultMode: 'hatch' },
  { key: 'wood', label: 'Holzdeck', swatch: '#b08a62', defaultMode: 'outline' },
  { key: 'stones', label: 'Trittplatten / Naturstein', swatch: '#ebe9e3', defaultMode: 'small' },
  {
    key: 'hedge', label: 'Hecken', swatch: '#3f6a2e', defaultMode: 'hatch',
    shadow: { offset: 4, blur: 4, alpha: 0.35 }, edgeShade: { radius: 3, alpha: 0.25 },
  },
  {
    key: 'taxus', label: 'Eibenhecke (Taxus)', swatch: '#2f6a1e', defaultMode: 'hatch',
    shadow: { offset: 4, blur: 4, alpha: 0.35 }, edgeShade: { radius: 3, alpha: 0.25 },
  },
  {
    key: 'building', label: 'Gebäude', swatch: '#f6f6f3', defaultMode: 'outline',
    shadow: { offset: 6, blur: 5, alpha: 0.3 }, keepLines: 0.45,
  },
  {
    key: 'treesExisting', label: 'Bäume (Bestand)', swatch: '#6f8f55', defaultMode: 'objects',
    shadow: { offset: 7, blur: 6, alpha: 0.4 }, edgeShade: { radius: 6, alpha: 0.35 },
  },
  {
    key: 'shrubs', label: 'Sträucher', swatch: '#4f7a3a', defaultMode: 'objects',
    shadow: { offset: 4, blur: 4, alpha: 0.35 }, edgeShade: { radius: 3, alpha: 0.3 },
  },
  {
    key: 'trees', label: 'Bäume (neu)', swatch: '#5d8a3e', defaultMode: 'objects',
    shadow: { offset: 7, blur: 6, alpha: 0.4 }, edgeShade: { radius: 6, alpha: 0.35 },
  },
  { key: 'lines', label: 'Linien (Mauern, Kanten)', swatch: '#6b6b66', defaultMode: 'fill' },
];

export const MATERIAL_BY_KEY = new Map(MATERIALS.map(m => [m.key, m]));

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
