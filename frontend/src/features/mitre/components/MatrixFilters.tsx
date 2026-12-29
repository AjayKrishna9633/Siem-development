import React from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Button.tsx';
import { Segmented } from '@/components/ui/Form.tsx';
import { MonoLabel } from '@/components/ui/Panel.tsx';
import { FilterSelect } from '@/components/common/ListToolbar.tsx';
import type { IAgentOption } from '@/features/agents';
import type { AlertStatusFilter } from '@/features/alerts/types/alert.types.ts';
import {
  RANGE_OPTIONS,
  SEVERITY_FILTER_OPTIONS,
  STATUS_FILTER_OPTIONS,
} from '@/features/alerts/utils/filters.ts';
import { cn } from '@/lib/cn.ts';
import type { IMatrixFilters, MatrixView } from '../types/mitre.types.ts';

const VIEWS: Record<MatrixView, string> = {
  seen: 'With alerts',
  all: 'All techniques',
  rules: 'Rules',
};
const VIEW_LABELS = Object.values(VIEWS);
const viewOf = (label: string): MatrixView =>
  (Object.keys(VIEWS) as MatrixView[]).find((view) => VIEWS[view] === label) ?? 'seen';
// A phone lists only the techniques with alerts.
const NOT_ON_PHONE = { [VIEWS.all]: 'max-md:hidden' };

interface IMatrixFiltersProps {
  filters: IMatrixFilters;
  view: MatrixView;
  agents: IAgentOption[];
  loading: boolean;
  hasActiveFilters: boolean;
  onChange: (patch: Partial<IMatrixFilters>) => void;
  onView: (view: MatrixView) => void;
  onClear: () => void;
  onRefresh: () => void;
}

export const MatrixFilters: React.FC<IMatrixFiltersProps> = ({
  filters,
  view,
  agents,
  loading,
  hasActiveFilters,
  onChange,
  onView,
  onClear,
  onRefresh,
}) => (
  <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
    {/* Rules don't depend on time, status or agent. */}
    {view !== 'rules' && (
      <>
        <div className="flex items-center gap-2" role="group" aria-label="Last activity">
          <MonoLabel>Active in:</MonoLabel>
          <Segmented
            options={RANGE_OPTIONS}
            value={filters.range}
            onChange={(range) => onChange({ range })}
          />
        </div>
        <FilterSelect
          label="Status"
          allLabel="Open"
          allValue="open"
          value={filters.status}
          options={STATUS_FILTER_OPTIONS}
          className="w-40"
          onChange={(status: AlertStatusFilter) => onChange({ status })}
        />
        <FilterSelect
          label="Severity"
          allLabel="All"
          value={filters.severity ?? 'all'}
          options={SEVERITY_FILTER_OPTIONS}
          className="w-32"
          onChange={(severity) => onChange({ severity: severity === 'all' ? undefined : severity })}
        />
        <FilterSelect
          label="Agent"
          allLabel="All agents"
          value={filters.agentId ?? 'all'}
          options={agents.map(({ id, label }) => ({ value: id, label }))}
          className="w-44"
          onChange={(agentId) => onChange({ agentId: agentId === 'all' ? undefined : agentId })}
        />
        {hasActiveFilters && (
          <Button size="sm" variant="ghost" onClick={onClear}>
            Clear filters
          </Button>
        )}
      </>
    )}
    <div className="ml-auto flex items-center gap-3">
      <div className="flex items-center gap-2" role="group" aria-label="Techniques">
        <MonoLabel>Show:</MonoLabel>
        <Segmented
          options={VIEW_LABELS}
          value={VIEWS[view]}
          optionClassName={NOT_ON_PHONE}
          onChange={(label) => onView(viewOf(label))}
        />
      </div>
      <button
        type="button"
        onClick={onRefresh}
        className="text-muted hover:text-ink"
        aria-label="Refresh"
      >
        <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
      </button>
    </div>
  </div>
);
