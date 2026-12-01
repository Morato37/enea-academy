import React, { useEffect, useRef, useState } from 'react';
import { Loader2, MapPinned, Pencil, X } from 'lucide-react';
import { nominatimService } from '../../lib/nominatimService';
import type { SiteLocation } from '../../lib/siteLocation';

type Suggestion = Awaited<ReturnType<typeof nominatimService.searchByQuery>>[number];

interface SiteLocationPickerProps {
  location: SiteLocation | null;
  onChange: (location: SiteLocation | null) => void;
  readOnly?: boolean;
}

/** Shows the site of the selection/project and lets the user set it with an address search. */
export const SiteLocationPicker: React.FC<SiteLocationPickerProps> = ({ location, onChange, readOnly }) => {
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!editing) return;
    const close = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) setEditing(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [editing]);

  useEffect(() => {
    if (!editing || query.trim().length < 2) { setSuggestions([]); return; }
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        setSuggestions(await nominatimService.searchByQuery(query.trim()));
      } catch {
        setSuggestions([]);
      }
      setSearching(false);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [query, editing]);

  const choose = (s: Suggestion) => {
    if (!s.countryCode) return;
    onChange({
      label: s.cityName || s.displayName,
      countryCode: s.countryCode.toUpperCase(),
      lat: s.latitude,
      lon: s.longitude,
    });
    setEditing(false);
    setQuery('');
    setSuggestions([]);
  };

  return (
    <div ref={wrapperRef} className="relative mt-1 text-sm">
      {!editing ? (
        <div className="flex items-center gap-1.5 text-gray-600">
          <MapPinned className="h-3.5 w-3.5 text-gray-400" />
          {location ? (
            <span>
              Site: {location.label} <span className="text-gray-400">({location.countryCode})</span>
            </span>
          ) : (
            <span className="text-gray-400">No site set – search a place in the Zone Map or Plant Catalog, or set it here</span>
          )}
          {!readOnly && (
            <button
              onClick={() => setEditing(true)}
              className="ml-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-cyan-700 hover:bg-cyan-50"
            >
              <Pencil className="h-3 w-3" />
              {location ? 'Change' : 'Set site'}
            </button>
          )}
          {!readOnly && location && (
            <button
              onClick={() => onChange(null)}
              className="inline-flex items-center rounded p-0.5 text-gray-300 hover:text-red-600"
              title="Remove site"
              aria-label="Remove site"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      ) : (
        <div className="relative w-80 max-w-full">
          <input
            autoFocus
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape') setEditing(false); }}
            placeholder="Search address or city…"
            className="w-full rounded-md border border-gray-300 px-2.5 py-1.5 text-sm text-gray-900 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500"
          />
          {searching && <Loader2 className="absolute right-2 top-2 h-4 w-4 animate-spin text-gray-400" />}
          {suggestions.length > 0 && (
            <ul className="absolute z-50 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
              {suggestions.map((s, i) => (
                <li key={`${s.latitude},${s.longitude},${i}`}>
                  <button
                    onClick={() => choose(s)}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-cyan-50"
                  >
                    <span className="truncate text-gray-800">{s.displayName}</span>
                    {s.countryCode && <span className="ml-auto shrink-0 text-xs text-gray-400">{s.countryCode.toUpperCase()}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
