import { useCallback, useState } from 'react';
import { useRemote } from '@/hooks/useRemote.ts';
import { useDebounced } from '@/hooks/useDebounced.ts';
import type { IPaging } from '@/components/common/ListToolbar.tsx';
import { agentsService } from '../api/agentsApi.ts';
import { searchProblem } from '../utils/inventory.ts';
import type { IInventoryList, IListRows, ListSection } from '../types/inventory.types.ts';

export const INVENTORY_PAGE_SIZE = 50;

// One list tab: the search box is debounced, a search the API would refuse is never sent (its
// problem is shown instead), and paging is done by the server.
export const useInventoryList = <S extends ListSection>(wazuhId: string, section: S) => {
  const [text, setText] = useState('');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const debounced = useDebounced(text.trim());
  const problem = searchProblem(text);

  // The last search the API accepts; while the box holds one it would refuse, the list stays put.
  // Adjusted during render (React's pattern for state derived from a changing value).
  if (debounced !== search && !searchProblem(debounced)) setSearch(debounced);

  const fetchPage = useCallback(
    () =>
      agentsService.inventoryList(wazuhId, section, {
        limit: INVENTORY_PAGE_SIZE,
        offset: (page - 1) * INVENTORY_PAGE_SIZE,
        ...(search && { search }),
      }),
    [wazuhId, section, page, search],
  );
  const remote = useRemote<IInventoryList<IListRows[S]>>(
    fetchPage,
    `Couldn't load the ${section}.`,
  );

  const total = remote.data?.total ?? 0;
  const offset = remote.data?.offset ?? 0;
  const shown = remote.data?.items.length ?? 0;
  const paging: IPaging = {
    page,
    pages: Math.max(1, Math.ceil(total / INVENTORY_PAGE_SIZE)),
    from: total ? offset + 1 : 0,
    to: offset + shown,
    total,
    setPage,
  };

  return { ...remote, text, setText, search, problem, paging };
};
