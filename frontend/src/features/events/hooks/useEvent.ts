import { useCallback } from 'react';
import { useRemote } from '@/hooks/useRemote.ts';
import { eventsService } from '../api/eventsApi.ts';

// The open event, always fetched: the list doesn't carry the raw alert.
export const useEvent = (id: string | null) => {
  const fetchEvent = useCallback(() => (id ? eventsService.get(id) : Promise.resolve(null)), [id]);
  const { data, loading, error } = useRemote(fetchEvent, 'Failed to load this event.');
  return {
    event: id && data?.id === id ? data : null,
    loading: !!id && loading,
    error: id ? error : null,
  };
};
