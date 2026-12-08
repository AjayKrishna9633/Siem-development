import { useCallback, useState } from 'react';
import { useRemote } from '@/hooks/useRemote.ts';
import { eventsService } from '../api/eventsApi.ts';
import type { IEventQuery } from '../types/event.types.ts';

export const PAGE_SIZE = 50;

// A cursor-paged list of events. `key` identifies the filters: when it changes, paging starts
// again from the newest page. The query's time range is worked out at fetch time, so "last 24
// hours" moves forward on every refresh.
export const useEventList = (
  key: string,
  buildQuery: () => IEventQuery,
  blockedReason: string | null = null,
) => {
  const [paging, setPaging] = useState<{ key: string; cursors: string[] }>({ key, cursors: [] });
  const cursors = paging.key === key ? paging.cursors : [];
  const cursor = cursors.at(-1);

  const fetchPage = useCallback(() => {
    if (blockedReason) return Promise.reject(new Error(blockedReason));
    return eventsService.list({ ...buildQuery(), limit: PAGE_SIZE, cursor });
    // buildQuery is recreated each render; `key` stands for what it depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, blockedReason, cursor]);

  const { data, loading, error, reload } = useRemote(fetchPage, 'Failed to load events.');

  return {
    events: data?.items ?? [],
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
