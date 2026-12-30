import React from 'react';
import { RefreshCw, X } from 'lucide-react';
import { Button } from '@/components/ui/Button.tsx';
import { Checkbox, Segmented } from '@/components/ui/Form.tsx';
import { MonoLabel } from '@/components/ui/Panel.tsx';
import { FilterSelect } from '@/components/common/ListToolbar.tsx';
import type { IAgentOption } from '@/features/agents';
import { MITRE_TECHNIQUES } from '@/features/mitre';
import { cn } from '@/lib/cn.ts';
import type { Severity } from '@/lib/severity.ts';
import type { AlertOwnerFilter, AlertStatusFilter, IAlertFilters } from '../types/alert.types.ts';
import {
  OWNER_LABELS,
  OWNER_OPTIONS,
  RANGE_OPTIONS,
  SEVERITY_FILTER_OPTIONS,
  STATUS_FILTER_OPTIONS,
} from '../utils/filters.ts';
import { RuleChip } from './RuleChip.tsx';

interface IAlertFiltersProps {
  filters: IAlertFilters;
  onChange: (patch: Partial<IAlertFilters>) => void;
  onClear: () => void;
  onRefresh: () => void;
  agents: IAgentOption[];
  loading: boolean;
  hasActiveFilters: boolean;
}

export const AlertFilters: React.FC<IAlertFiltersProps> = ({
  filters,
  onChange,
  onClear,
  onRefresh,
  agents,
  loading,
  hasActiveFilters,
}) => {
  const ownerLabels = OWNER_OPTIONS.map((o) => OWNER_LABELS[o]);
  return (
    <div className="flex flex-col gap-3 border-b border-line p-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2" role="group" aria-label="Assignee">
          <MonoLabel>Show:</MonoLabel>
          <Segmented
            options={ownerLabels}
            value={OWNER_LABELS[filters.owner]}
            onChange={(label) =>
              onChange({
                owner: OWNER_OPTIONS.find((o) => OWNER_LABELS[o] === label) as AlertOwnerFilter,
              })
            }
          />
        </div>
        <span className="h-6 w-px bg-line-strong" />
        <div className="flex items-center gap-2" role="group" aria-label="Last activity">
          <MonoLabel>Active in:</MonoLabel>
          <Segmented
            options={RANGE_OPTIONS}
            value={filters.range}
            onChange={(range) => onChange({ range })}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <FilterSelect
          label="Status"
          allLabel="Open"
          allValue="open"
          value={filters.status}
          options={STATUS_FILTER_OPTIONS}
          className="w-44"
          onChange={(status: AlertStatusFilter) => onChange({ status })}
        />
        <FilterSelect
          label="Severity"
          allLabel="All"
          value={filters.severity ?? 'all'}
          options={SEVERITY_FILTER_OPTIONS}
          className="w-36"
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
        <Checkbox
          checked={!!filters.escalated}
          onChange={(checked) => onChange({ escalated: checked || undefined })}
          label="Escalated only"
        />
        {filters.technique && (
          <button
            type="button"
            onClick={() => onChange({ technique: undefined })}
            aria-label={`Remove technique ${filters.technique}`}
            className="inline-flex h-8 items-center gap-2 rounded border border-accent/50 bg-accent/10 px-2.5 text-xs text-ink hover:bg-accent/20"
          >
            <span className="font-mono">{filters.technique}</span>
            {MITRE_TECHNIQUES[filters.technique]}
            <X className="size-3.5 text-muted" />
          </button>
        )}
        {filters.ruleId && (
          <RuleChip ruleId={filters.ruleId} onRemove={() => onChange({ ruleId: undefined })} />
        )}
        {hasActiveFilters && (
          <Button size="sm" variant="ghost" onClick={onClear}>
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
    </div>
  );
};
