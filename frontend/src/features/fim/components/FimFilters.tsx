import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Button.tsx';
import { SearchInput, Segmented } from '@/components/ui/Form.tsx';
import { MonoLabel } from '@/components/ui/Panel.tsx';
import { FilterSelect } from '@/components/common/ListToolbar.tsx';
import { useDebounced } from '@/hooks/useDebounced.ts';
import { cn } from '@/lib/cn.ts';
import { CHANGE_LABELS, RANGE_OPTIONS, isFullPath } from '../utils/fim.ts';
import type { FimChangeType, IFimFilters } from '../types/fim.types.ts';

export interface IAgentOption {
  id: string;
  label: string;
}

interface IFimFiltersProps {
  filters: IFimFilters;
  onChange: (patch: Partial<IFimFilters>) => void;
  onClear: () => void;
  onRefresh: () => void;
  agents: IAgentOption[];
  loading: boolean;
  hasActiveFilters: boolean;
}

const CHANGE_OPTIONS = (Object.keys(CHANGE_LABELS) as FimChangeType[]).map((value) => ({
  value,
  label: CHANGE_LABELS[value],
}));

export const FimFilters: React.FC<IFimFiltersProps> = ({
  filters,
  onChange,
  onClear,
  onRefresh,
  agents,
  loading,
  hasActiveFilters,
}) => {
  const [text, setText] = useState(filters.path ?? '');
  const debounced = useDebounced(text.trim());
  // A path that isn't a full one is never sent; the hint says why instead.
  const invalid = debounced !== '' && !isFullPath(debounced);
  const mode = filters.pathMode ?? 'folder';

  useEffect(() => {
    if (invalid) return;
    if (debounced !== (filters.path ?? '')) {
      onChange(
        debounced ? { path: debounced, pathMode: mode } : { path: undefined, pathMode: undefined },
      );
    }
    // `filters` is left out to avoid a loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced, invalid]);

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
          label="Agent"
          allLabel="All agents"
          value={filters.agentId ?? 'all'}
          options={agents.map((a) => ({ value: a.id, label: a.label }))}
          className="w-44"
          onChange={(v) => onChange({ agentId: v === 'all' ? undefined : v })}
        />
        <FilterSelect
          label="Change"
          allLabel="Any"
          value={filters.change ?? 'all'}
          options={CHANGE_OPTIONS}
          className="w-32"
          onChange={(v) => onChange({ change: v === 'all' ? undefined : (v as FimChangeType) })}
        />
      </div>

      <div className="flex flex-wrap items-center gap-3 px-3 pb-3">
        <div className="flex items-center gap-2" role="group" aria-label="Path match">
          <Segmented
            options={['folder', 'file'] as const}
            value={mode}
            onChange={(pathMode) =>
              onChange({ pathMode, ...(filters.path && { path: filters.path }) })
            }
          />
        </div>
        <SearchInput
          mono
          value={text}
          maxLength={1024}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            mode === 'folder'
              ? 'EVERYTHING UNDER A FOLDER, E.G. /etc/ssh'
              : 'ONE FILE, E.G. /etc/ssh/sshd_config'
          }
          aria-label={mode === 'folder' ? 'Folder' : 'File path'}
          aria-invalid={invalid}
          className="w-96 [&_input]:h-8"
        />
        {invalid && (
          <p role="alert" className="text-xs text-high">
            Use a full path, starting with / (or C:\ or HKEY_ on Windows).
          </p>
        )}
        {hasActiveFilters && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setText('');
              onClear();
            }}
          >
            Clear filters
          </Button>
        )}
        <button
          type="button"
          onClick={onRefresh}
          className="ml-auto grid size-8 place-items-center rounded text-muted hover:bg-raised hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          aria-label="Refresh"
        >
          <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
        </button>
      </div>
    </div>
  );
};
