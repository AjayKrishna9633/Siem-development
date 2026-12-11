import { useCallback, useEffect, useRef, useState } from 'react';
import { useRemote } from '@/hooks/useRemote.ts';
import { useDebounced } from '@/hooks/useDebounced.ts';
import { apiErrorMessage } from '@/lib/errors.ts';
import type { IPaging } from '@/components/common/ListToolbar.tsx';
import { searchProblem } from '@/features/agents';
import { fimService } from '../api/fimApi.ts';
import type { IFimChangeQuery, IFimFileList, IFimScan } from '../types/fim.types.ts';

export const CHANGES_PAGE_SIZE = 50;
export const FILES_PAGE_SIZE = 50;

// The File integrity timeline, paged by cursor. `key` stands for the filters: a new key starts
// again from the newest page. The time range is worked out at fetch time.
export const useFimChanges = (key: string, buildQuery: () => IFimChangeQuery) => {
  const [paging, setPaging] = useState<{ key: string; cursors: string[] }>({ key, cursors: [] });
  const cursors = paging.key === key ? paging.cursors : [];
  const cursor = cursors.at(-1);

  const fetchPage = useCallback(
    () => fimService.listChanges({ ...buildQuery(), limit: CHANGES_PAGE_SIZE, cursor }),
    // buildQuery is recreated each render; `key` stands for what it depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, cursor],
  );
  const { data, loading, error, reload } = useRemote(fetchPage, 'Failed to load file changes.');

  return {
    changes: data?.items ?? [],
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

export const useFimChange = (id: string | null) => {
  const fetchChange = useCallback(
    () => (id ? fimService.getChange(id) : Promise.resolve(null)),
    [id],
  );
  const { data, loading, error } = useRemote(fetchChange, 'Failed to load this change.');
  return {
    change: id && data?.id === id ? data : null,
    loading: !!id && loading,
    error: id ? error : null,
  };
};

// The agent's Files tab: like the inventory tabs (debounced search, a search the API would refuse
// is never sent, paging by the server). `refreshKey` reloads it, e.g. after a scan.
export const useAgentFiles = (wazuhId: string, refreshKey: number) => {
  const [text, setText] = useState('');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const debounced = useDebounced(text.trim());
  const problem = searchProblem(text);
  if (debounced !== search && !searchProblem(debounced)) {
    setSearch(debounced);
    setPage(1);
  }

  const fetchPage = useCallback(
    () =>
      fimService.listFiles(wazuhId, {
        limit: FILES_PAGE_SIZE,
        offset: (page - 1) * FILES_PAGE_SIZE,
        ...(search && { search }),
      }),
    // refreshKey only forces a new request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [wazuhId, page, search, refreshKey],
  );
  const remote = useRemote<IFimFileList>(fetchPage, "Couldn't load the monitored files.");
  const total = remote.data?.total ?? 0;
  const offset = remote.data?.offset ?? 0;
  const paging: IPaging = {
    page,
    pages: Math.max(1, Math.ceil(total / FILES_PAGE_SIZE)),
    from: total ? offset + 1 : 0,
    to: offset + (remote.data?.items.length ?? 0),
    total,
    setPage,
  };
  return { ...remote, text, setText, search, problem, paging };
};

export const SCAN_POLL_MS = 2_000;
// A scan that hasn't finished after this long is left to finish on its own. A scan ends only once
// its alerts are sent, at most 50 a second by default: 10,000 changed files took 3.4 minutes.
export const SCAN_WATCH_MS = 15 * 60_000;

type ScanState = 'idle' | 'starting' | 'scanning';

// The last scan, and Scan now: after starting a scan it polls until the scan has an end, then
// calls onFinished (to reload the file list).
export const useFimScan = (wazuhId: string, onFinished: () => void) => {
  const fetchScan = useCallback(() => fimService.lastScan(wazuhId), [wazuhId]);
  const remote = useRemote<IFimScan | null>(fetchScan, "Couldn't load the last scan.");
  const [scan, setScan] = useState<IFimScan | null | undefined>(undefined);
  const [state, setState] = useState<ScanState>('idle');
  const [problem, setProblem] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The latest onFinished, kept for the poll that outlives the render that started it.
  const finished = useRef(onFinished);
  useEffect(() => {
    finished.current = onFinished;
  }, [onFinished]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const current = scan === undefined ? remote.data : scan;

  const start = async () => {
    if (state !== 'idle') return;
    setProblem(null);
    setState('starting');
    const before = current?.startedAt ?? null;
    try {
      await fimService.startScan(wazuhId);
    } catch (err: unknown) {
      setState('idle');
      setProblem(apiErrorMessage(err, "Couldn't start a scan."));
      return;
    }
    setState('scanning');
    const until = Date.now() + SCAN_WATCH_MS;
    const poll = async () => {
      try {
        const latest = await fimService.lastScan(wazuhId);
        setScan(latest);
        if (latest?.startedAt && latest.startedAt !== before && latest.endedAt) {
          setState('idle');
          finished.current();
          return;
        }
      } catch {
        // Keep trying until the watch ends; a passing error shouldn't stop it.
      }
      if (Date.now() < until) timer.current = setTimeout(() => void poll(), SCAN_POLL_MS);
      else setState('idle');
    };
    timer.current = setTimeout(() => void poll(), SCAN_POLL_MS);
  };

  return { scan: current, loading: remote.loading, error: remote.error, state, problem, start };
};

// The Files tab's notices. A failed check shows nothing: the notices are a hint, not the tab.
export const useFimCapabilities = (wazuhId: string) => {
  const fetchCapabilities = useCallback(() => fimService.capabilities(wazuhId), [wazuhId]);
  const { data } = useRemote(fetchCapabilities, "Couldn't check what this agent records.");
  return data;
};
