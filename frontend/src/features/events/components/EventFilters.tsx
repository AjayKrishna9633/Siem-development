import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Button.tsx';
import { SearchInput, Segmented } from '@/components/ui/Form.tsx';
import { MonoLabel } from '@/components/ui/Panel.tsx';
import { FilterSelect } from '@/components/common/ListToolbar.tsx';
import { useDebounced } from '@/hooks/useDebounced.ts';
import { cn } from '@/lib/cn.ts';
import type { Severity } from '@/lib/severity.ts';
import { COMMON_GROUPS, RANGE_OPTIONS, SEVERITY_OPTIONS } from '../constants/events.ts';
import { MAX_SEARCH_LENGTH, MIN_SEARCH_LENGTH } from '../utils/filters.ts';
import type { IEventFilters } from '../types/event.types.ts';
import { CustomRange } from './CustomRange.tsx';

export interface IAgentOption {
  id: string;
  label: string;
}

interface IEventFiltersProps {
  filters: IEventFilters;
  onChange: (patch: Partial<IEventFilters>) => void;
  onClear: () => void;
  onRefresh: () => void;
  agents: IAgentOption[];
  loading: boolean;
  hasActiveFilters: boolean;
  rangeError: string | null;
}

export const EventFilters: React.FC<IEventFiltersProps> = ({
  filters,
  onChange,
  onClear,
  onRefresh,
  agents,
  loading,
  hasActiveFilters,
  rangeError,
}) => {
  const [text, setText] = useState(filters.q ?? '');
  const debounced = useDebounced(text.trim());
  // One or two characters can't be searched; wait for a third rather than search for nothing.
  const tooShort = debounced.length > 0 && debounced.length < MIN_SEARCH_LENGTH;

  useEffect(() => {
    if (tooShort) return;
    if (debounced !== (filters.q ?? '')) onChange({ q: debounced || undefined });
    // `filters.q` is left out to avoid a loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced, tooShort]);

  // A group picked from an event may not be one of the common ones; still show it as selected.
  const groups =
    filters.group && !COMMON_GROUPS.some((g) => g.value === filters.group)
      ? [...COMMON_GROUPS, { value: filters.group, label: filters.group }]
      : COMMON_GROUPS;

  const clear = () => {
    setText('');
    onClear();
  };

  return (
    <div className="border-b border-line">
      <div className="flex flex-wrap items-center gap-3 p-3">
        <div className="flex items-center gap-2" role="group" aria-label="Time range">
          <MonoLabel>Range:</MonoLabel>
          <Segmented
            options={RANGE_OPTIONS}
            value={filters.range}
            onChange={(range) => onChange({ range })}
          />
        </div>
        <span className="h-6 w-px bg-line-strong" />
        <FilterSelect
          label="Severity"
          allLabel="All"
          value={filters.severity ?? 'all'}
          options={SEVERITY_OPTIONS}
          className="w-40"
          onChange={(v) => onChange({ severity: v === 'all' ? undefined : (v as Severity) })}
        />
        <FilterSelect
          label="Agent"
          allLabel="All agents"
          value={filters.agentId ?? 'all'}
          options={agents.map((a) => ({ value: a.id, label: a.label }))}
          className="w-44"
          onChange={(v) => onChange({ agentId: v === 'all' ? undefined : v })}
        />
        <FilterSelect
          label="Type"
          allLabel="Everything"
          value={filters.group ?? 'all'}
          options={groups}
          className="w-52"
          onChange={(v) => onChange({ group: v === 'all' ? undefined : v })}
        />
      </div>

      <div className="flex flex-wrap items-center gap-3 px-3 pb-3">
        <SearchInput
          mono
          value={text}
          maxLength={MAX_SEARCH_LENGTH}
          onChange={(e) => setText(e.target.value)}
          placeholder="SEARCH RULE, AGENT, USER, IP OR LOG TEXT..."
          aria-label="Search events"
          aria-describedby={tooShort ? 'event-search-hint' : undefined}
          className="w-96 [&_input]:h-8"
        />
        {tooShort && (
          <p id="event-search-hint" className="text-xs text-subtle">
            Type at least {MIN_SEARCH_LENGTH} characters to search.
          </p>
        )}
        {hasActiveFilters && (
          <Button size="sm" variant="ghost" onClick={clear}>
            Clear filters
          </Button>
        )}
        <button
          type="button"
          onClick={onRefresh}
          className="ml-auto text-muted hover:text-ink"
          aria-label="Refresh"
        >
          <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
        </button>
      </div>

      {filters.range === 'custom' && (
        <CustomRange
          from={filters.from}
          to={filters.to}
          error={rangeError}
          onChange={onChange}
          className="px-3 pb-3"
        />
      )}
    </div>
  );
};
