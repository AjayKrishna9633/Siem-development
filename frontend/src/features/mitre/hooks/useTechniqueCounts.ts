import { useCallback } from 'react';
import { toQuery } from '@/features/alerts/utils/filters.ts';
import { useRemote } from '@/hooks/useRemote.ts';
import { mitreService } from '../api/mitreApi.ts';
import type { IMatrixFilters } from '../types/mitre.types.ts';
import { filtersKey, toAlertFilters } from '../utils/filters.ts';

export const useTechniqueCounts = (filters: IMatrixFilters) => {
  const key = filtersKey(filters);
  const fetchCounts = useCallback(
    () => mitreService.counts(toQuery(toAlertFilters(filters), new Date())),
    // filters is a new object each render; `key` stands for it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
  const { data, loading, error, reload } = useRemote(fetchCounts, 'Failed to load the matrix.');
  return {
    counts: data,
    firstLoad: loading && !data,
    refreshing: loading && !!data,
    error,
    reload,
  };
};
