import type { Severity } from '@/lib/severity.ts';
import { isUuid } from '@/utils/validation.ts';
import type {
  AlertOwnerFilter,
  AlertRange,
  AlertStatusFilter,
  IAlertFilters,
  IAlertQuery,
} from '../types/alert.types.ts';

const DAY_MS = 86_400_000;
const RANGE_DAYS: Record<AlertRange, number> = { '7d': 7, '30d': 30, '90d': 90 };

export const RANGE_OPTIONS: readonly AlertRange[] = ['7d', '30d', '90d'];
export const DEFAULT_RANGE: AlertRange = '30d';

export const STATUS_FILTER_OPTIONS: { value: Exclude<AlertStatusFilter, 'open'>; label: string }[] =
  [
    { value: 'new', label: 'New' },
    { value: 'acknowledged', label: 'Acknowledged' },
    { value: 'investigating', label: 'Investigating' },
    { value: 'closed', label: 'Closed (any)' },
    { value: 'resolved', label: 'Resolved' },
    { value: 'false_positive', label: 'False positive' },
    { value: 'all', label: 'All statuses' },
  ];

export const SEVERITY_FILTER_OPTIONS: { value: Severity; label: string }[] = [
  { value: 'critical', label: 'Critical' },
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
];

export const OWNER_OPTIONS: readonly AlertOwnerFilter[] = ['everyone', 'mine', 'unassigned'];
export const OWNER_LABELS: Record<AlertOwnerFilter, string> = {
  everyone: 'Everyone',
  mine: 'Assigned to me',
  unassigned: 'Unassigned',
};

const STATUS_QUERY: Record<AlertStatusFilter, string | undefined> = {
  open: undefined,
  closed: 'resolved,false_positive',
  all: 'new,acknowledged,investigating,resolved,false_positive',
  new: 'new',
  acknowledged: 'acknowledged',
  investigating: 'investigating',
  resolved: 'resolved',
  false_positive: 'false_positive',
};

const AGENT_ID = /^\d{3,16}$/;
const TECHNIQUE_ID = /^T\d{4}(\.\d{3})?$/;

export const isTechniqueId = (value: string): boolean => TECHNIQUE_ID.test(value);

const oneOf = <T extends string>(value: string | null, options: readonly T[]): T | undefined =>
  options.find((o) => o === value);

// Anything in the URL that isn't valid is dropped rather than sent to the API.
export const filtersFromParams = (params: URLSearchParams): IAlertFilters => {
  const agentId = params.get('agent');
  const technique = params.get('technique');
  // Lowercase, as the API writes it: the rule's name is looked up by comparing ids.
  const ruleId = params.get('rule')?.toLowerCase();
  return {
    status: oneOf(params.get('status'), Object.keys(STATUS_QUERY) as AlertStatusFilter[]) ?? 'open',
    severity: oneOf(
      params.get('severity'),
      SEVERITY_FILTER_OPTIONS.map((o) => o.value),
    ),
    ...(agentId && AGENT_ID.test(agentId) && { agentId }),
    owner: oneOf(params.get('owner'), OWNER_OPTIONS) ?? 'everyone',
    ...(params.get('escalated') === 'true' && { escalated: true }),
    ...(technique && isTechniqueId(technique) && { technique }),
    ...(ruleId && isUuid(ruleId) && { ruleId }),
    range: oneOf(params.get('range'), RANGE_OPTIONS) ?? DEFAULT_RANGE,
  };
};

export const filtersToParams = (filters: IAlertFilters): URLSearchParams => {
  const params = new URLSearchParams();
  if (filters.status !== 'open') params.set('status', filters.status);
  if (filters.severity) params.set('severity', filters.severity);
  if (filters.agentId) params.set('agent', filters.agentId);
  if (filters.owner !== 'everyone') params.set('owner', filters.owner);
  if (filters.escalated) params.set('escalated', 'true');
  if (filters.technique) params.set('technique', filters.technique);
  if (filters.ruleId) params.set('rule', filters.ruleId);
  if (filters.range !== DEFAULT_RANGE) params.set('range', filters.range);
  return params;
};

// No end is sent: this computer's clock may be behind and would hide the newest alerts.
export const toQuery = (filters: IAlertFilters, now: Date): IAlertQuery => ({
  from: new Date(now.getTime() - RANGE_DAYS[filters.range] * DAY_MS).toISOString(),
  ...(STATUS_QUERY[filters.status] && { status: STATUS_QUERY[filters.status] }),
  ...(filters.severity && { severity: filters.severity }),
  ...(filters.agentId && { agentId: filters.agentId }),
  ...(filters.owner === 'mine' && { mine: true }),
  ...(filters.owner === 'unassigned' && { unassigned: true }),
  ...(filters.escalated && { escalated: true }),
  ...(filters.technique && { mitre: filters.technique }),
  ...(filters.ruleId && { rule: filters.ruleId }),
});

export const hasActiveFilters = (filters: IAlertFilters): boolean =>
  filtersToParams(filters).toString() !== '';
