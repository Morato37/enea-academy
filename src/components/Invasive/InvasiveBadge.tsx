import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { invasiveLabel } from '../../lib/invasive';

/** Warning badge for a plant on the invasive list of the project's country. */
export const InvasiveBadge: React.FC<{ country: string; compact?: boolean; className?: string }> = ({ country, compact, className = '' }) => (
  <span
    className={`inline-flex items-center gap-1 rounded border border-red-300 bg-red-50 font-semibold text-red-700 ${
      compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-1 text-xs'
    } ${className}`}
    title={`${invasiveLabel(country)} – listed as an invasive species for sites in this country`}
  >
    <AlertTriangle className={compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} />
    {invasiveLabel(country)}
  </span>
);
