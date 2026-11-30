import React, { useMemo } from 'react';
import { matureDiameter, POT_DIAMETER_CM, speciesLinks, textColorOn } from '../../lib/plantingPlan';
import type { PlanSpecies, PlantingLayout } from '../../lib/plantingPlan';

interface PlanViewProps {
  species: PlanSpecies[];
  /** Display colour per species (same order as species). */
  colors: string[];
  layout: PlantingLayout;
  showMature: boolean;
  showLinks: boolean;
  showGrid: boolean;
  /** Show the species number on each plant instead of the black centre dot. */
  showNumbers: boolean;
  /** Species to emphasise (the others are dimmed); null shows all. */
  highlight: number | null;
  onSelectSpecies: (index: number | null) => void;
}

const PAD = 45;

/** Extra room on the right for the height label. */
const RIGHT_LABEL = 30;
const DOT_CM = 2.2;

/** The planting plan drawn to scale (1 SVG unit = 1 cm). */
export const PlanView: React.FC<PlanViewProps> = ({
  species, colors, layout, showMature, showLinks, showGrid, showNumbers, highlight, onSelectSpecies,
}) => {
  const { bed, plants, conflicts } = layout;
  const W = bed.widthCm;
  const H = bed.heightCm;
  const links = useMemo(() => (showLinks ? speciesLinks(plants, species) : []), [showLinks, plants, species]);
  const conflictPlants = useMemo(() => {
    const set = new Set<number>();
    for (const c of conflicts) { set.add(c.a); set.add(c.b); }
    return set;
  }, [conflicts]);

  const dim = (si: number) => (highlight === null || highlight === si ? 1 : 0.18);
  // Line widths scale with the bed so large beds stay readable.
  const unit = Math.max(1, Math.max(W, H) / 600);

  const gridLines: React.ReactNode[] = [];
  if (showGrid) {
    for (let x = 0; x <= W; x += bed.gridCm) {
      gridLines.push(<line key={`gx${x}`} x1={x} y1={0} x2={x} y2={H} stroke={x % 100 === 0 ? '#c4c4c4' : '#e2e2e2'} strokeWidth={0.4 * unit} />);
    }
    for (let y = 0; y <= H; y += bed.gridCm) {
      gridLines.push(<line key={`gy${y}`} x1={0} y1={y} x2={W} y2={y} stroke={y % 100 === 0 ? '#c4c4c4' : '#e2e2e2'} strokeWidth={0.4 * unit} />);
    }
  }

  const fmtM = (cm: number) => `${(cm / 100).toLocaleString('en', { maximumFractionDigits: 2 })} m`;
  const font = 11 * unit;

  return (
    <svg
      viewBox={`${-PAD * unit} ${-PAD * unit} ${W + (2 * PAD + RIGHT_LABEL) * unit} ${H + 2 * PAD * unit}`}
      className="w-full h-auto bg-white select-none"
      onClick={() => onSelectSpecies(null)}
      role="img"
      aria-label="Planting plan"
    >
      {gridLines}
      <rect x={0} y={0} width={W} height={H} fill="none" stroke="#1f2937" strokeWidth={1.6 * unit} />
      <rect
        x={bed.marginCm} y={bed.marginCm} width={W - 2 * bed.marginCm} height={H - 2 * bed.marginCm}
        fill="none" stroke="#1f2937" strokeWidth={0.7 * unit}
      />

      {showMature && plants.map((p, i) => {
        const s = species[p.speciesIndex];
        const d = matureDiameter(s);
        if (!d) return null;
        return (
          <circle
            key={`m${i}`} cx={p.x} cy={p.y} r={d / 2}
            fill={colors[p.speciesIndex]} fillOpacity={0.22 * dim(p.speciesIndex)}
            stroke="#374151" strokeOpacity={0.75 * dim(p.speciesIndex)} strokeWidth={0.6 * unit}
            strokeDasharray={`${3 * unit} ${2 * unit}`}
          />
        );
      })}

      {links.map(([a, b], i) => (
        <line
          key={`l${i}`} x1={plants[a].x} y1={plants[a].y} x2={plants[b].x} y2={plants[b].y}
          stroke="#374151" strokeWidth={0.5 * unit} strokeOpacity={0.8 * dim(plants[a].speciesIndex)}
        />
      ))}

      {plants.map((p, i) => {
        const s = species[p.speciesIndex];
        const o = dim(p.speciesIndex);
        return (
          <g
            key={`p${i}`}
            className="cursor-pointer"
            onClick={e => { e.stopPropagation(); onSelectSpecies(highlight === p.speciesIndex ? null : p.speciesIndex); }}
          >
            <title>{s.botanicalName}</title>
            <circle
              cx={p.x} cy={p.y} r={POT_DIAMETER_CM[s.potSize] / 2}
              fill={colors[p.speciesIndex]} fillOpacity={o}
              stroke="#ffffff" strokeOpacity={o} strokeWidth={1.2 * unit}
            />
            {showNumbers ? (
              <text
                x={p.x} y={p.y} textAnchor="middle" dominantBaseline="central"
                fontSize={Math.max(6, POT_DIAMETER_CM[s.potSize] * 0.62)} fontWeight={700}
                fill={textColorOn(colors[p.speciesIndex])} fillOpacity={o}
              >
                {p.speciesIndex + 1}
              </text>
            ) : (
              <circle cx={p.x} cy={p.y} r={DOT_CM * Math.min(unit, 2)} fill="#111827" fillOpacity={o} />
            )}
            {conflictPlants.has(i) && (
              <circle cx={p.x} cy={p.y} r={POT_DIAMETER_CM[s.potSize] / 2 + 3 * unit} fill="none" stroke="#dc2626" strokeWidth={1.4 * unit} />
            )}
          </g>
        );
      })}

      {/* Dimensions */}
      <line x1={0} y1={-18 * unit} x2={W} y2={-18 * unit} stroke="#1f2937" strokeWidth={0.8 * unit} />
      <text x={W} y={-24 * unit} textAnchor="end" fontSize={font} fill="#374151">{fmtM(W)}</text>
      <line x1={W + 18 * unit} y1={0} x2={W + 18 * unit} y2={H} stroke="#1f2937" strokeWidth={0.8 * unit} />
      <text x={W + 22 * unit} y={font} fontSize={font} fill="#374151">{fmtM(H)}</text>

      {/* Scale bar: 10 cm grid */}
      <line x1={0} y1={H + 22 * unit} x2={bed.gridCm} y2={H + 22 * unit} stroke="#1f2937" strokeWidth={1.4 * unit} />
      <text x={bed.gridCm + 6 * unit} y={H + 22 * unit + font / 3} fontSize={font} fill="#374151">{bed.gridCm} cm grid</text>
    </svg>
  );
};
