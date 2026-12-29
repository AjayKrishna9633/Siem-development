import {
  DEFAULT_RANGE,
  filtersFromParams as alertFiltersFromParams,
  filtersToParams as alertFiltersToParams,
  isTechniqueId,
} from '@/features/alerts/utils/filters.ts';
import type { IAlertFilters } from '@/features/alerts/types/alert.types.ts';
import type { IMatrixFilters, MatrixView } from '../types/mitre.types.ts';

const VIEW_PARAM = 'view';
const TECHNIQUE_PARAM = 'technique';

export const DEFAULT_FILTERS: IMatrixFilters = { status: 'open', range: DEFAULT_RANGE };

export const toAlertFilters = (filters: IMatrixFilters): IAlertFilters => ({
  ...filters,
  owner: 'everyone',
});

export interface IMatrixState {
  filters: IMatrixFilters;
  view: MatrixView;
  // The open technique, always a main one.
  technique: string | null;
}

const viewFrom = (value: string | null): MatrixView =>
  value === 'all' || value === 'rules' ? value : 'seen';

export const stateFromParams = (params: URLSearchParams): IMatrixState => {
  const { status, severity, agentId, range, technique } = alertFiltersFromParams(params);
  return {
    filters: { status, range, ...(severity && { severity }), ...(agentId && { agentId }) },
    view: viewFrom(params.get(VIEW_PARAM)),
    technique: technique?.split('.')[0] ?? null,
  };
};

export const stateToParams = ({ filters, view, technique }: IMatrixState): URLSearchParams => {
  const params = alertFiltersToParams(toAlertFilters(filters));
  if (view !== 'seen') params.set(VIEW_PARAM, view);
  if (technique) params.set(TECHNIQUE_PARAM, technique);
  return params;
};

export const filtersKey = (filters: IMatrixFilters): string =>
  alertFiltersToParams(toAlertFilters(filters)).toString();

// The Alerts page with the same filters, on this technique. Null for an id it can't filter by.
export const alertsPath = (filters: IMatrixFilters, technique: string): string | null =>
  isTechniqueId(technique)
    ? `/alerts?${alertFiltersToParams({ ...toAlertFilters(filters), technique })}`
    : null;
