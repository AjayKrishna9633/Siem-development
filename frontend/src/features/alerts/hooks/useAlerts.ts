import { useCallback, useState } from 'react';
import { useRemote } from '@/hooks/useRemote.ts';
import { alertsService } from '../api/alertsApi.ts';
import type { IAlertQuery } from '../types/alert.types.ts';

export const PAGE_SIZE = 50;

// A cursor-paged list. When `key` (the filters) changes, paging starts again from the newest.
export const useAlertList = (key: string, buildQuery: () => IAlertQuery) => {
  const [paging, setPaging] = useState<{ key: string; cursors: string[] }>({ key, cursors: [] });
  const cursors = paging.key === key ? paging.cursors : [];
  const cursor = cursors.at(-1);

  const fetchPage = useCallback(
    () => alertsService.list({ ...buildQuery(), limit: PAGE_SIZE, cursor }),
    // buildQuery is recreated each render; `key` stands for what it depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, cursor],
  );
  const { data, loading, error, reload } = useRemote(fetchPage, 'Failed to load alerts.');

  return {
    alerts: data?.items ?? [],
    firstLoad: loading && !data,
    refreshing: loading && !!data,
    error,
    reload,
    pageNumber: cursors.length + 1,
    hasNewer: cursors.length > 0,
    hasOlder: !!data?.nextCursor,
    older: () => {
      if (data?.nextCursor) setPaging({ key, cursors: [...cursors, data.nextCursor] });
    },
    newer: () => setPaging({ key, cursors: cursors.slice(0, -1) }),
  };
};

export const useAlertSummary = () => {
  const fetchSummary = useCallback(() => alertsService.summary(), []);
  const { data, loading, reload } = useRemote(fetchSummary, 'Failed to load the alert summary.');
  return { summary: data, loading: loading && !data, reload };
};

export const useAlert = (id: string | null) => {
  const fetchAlert = useCallback(() => (id ? alertsService.get(id) : Promise.resolve(null)), [id]);
  const { data, loading, error, reload } = useRemote(fetchAlert, 'Failed to load this alert.');
  return {
    detail: id && data?.alert.id === id ? data : null,
    loading: !!id && loading,
    error: id ? error : null,
    reload,
  };
};
