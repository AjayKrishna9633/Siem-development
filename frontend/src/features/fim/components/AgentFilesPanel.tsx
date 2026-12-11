import React, { useState } from 'react';
import { Link } from 'react-router';
import { ScanSearch } from 'lucide-react';
import { Table, THead, Th, Tr, Td } from '@/components/ui/Table.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { ListToolbar } from '@/components/common/ListToolbar.tsx';
import { TableStatusRow } from '@/components/common/TableStatusRow.tsx';
import { RelativeTime } from '@/components/common/RelativeTime.tsx';
import { useAuthStore, can } from '@/features/auth';
import { useAgentFiles, useFimCapabilities, useFimScan } from '../hooks/useFim.ts';
import { FimCapabilityNotices } from './FimCapabilityNotices.tsx';
import { formatBytes } from '../utils/fim.ts';
import type { IFimScan } from '../types/fim.types.ts';

const seconds = (scan: IFimScan): number | null => {
  if (!scan.startedAt || !scan.endedAt) return null;
  const ms = new Date(scan.endedAt).getTime() - new Date(scan.startedAt).getTime();
  return Number.isFinite(ms) && ms >= 0 ? Math.round(ms / 1000) : null;
};

// The agent detail page's Files tab: what Wazuh's FIM tracks on this agent now, its last scan,
// and (for admins) Scan now. The history of changes is on the File integrity page.
export const AgentFilesPanel: React.FC<{ agentId: string }> = ({ agentId }) => {
  const { user } = useAuthStore();
  const [refreshKey, setRefreshKey] = useState(0);
  const files = useAgentFiles(agentId, refreshKey);
  const scan = useFimScan(agentId, () => setRefreshKey((k) => k + 1));
  const capabilities = useFimCapabilities(agentId);
  const rows = files.data?.items ?? [];

  const status = (() => {
    if (files.loading && rows.length === 0) return 'LOADING...';
    if (rows.length === 0) {
      return files.search
        ? `Nothing matches "${files.search}"`
        : "No monitored files reported yet. They appear after the agent's first scan.";
    }
    return null;
  })();

  const last = scan.scan;
  const took = last ? seconds(last) : null;

  return (
    <div>
      <FimCapabilityNotices capabilities={capabilities} showFix={can(user, 'agents.manage')} />
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 text-sm">
        <span className="text-muted">Last scan:</span>
        {scan.state === 'scanning' || (last?.startedAt && !last.endedAt) ? (
          <span className="text-ink" role="status">
            Scanning…
          </span>
        ) : last?.endedAt ? (
          <span className="text-ink">
            <RelativeTime value={last.endedAt} />
            {took !== null && (
              <span className="text-muted">
                {' '}
                · took {took < 1 ? 'under a second' : `${took} s`}
              </span>
            )}
          </span>
        ) : (
          <span className="text-muted">{scan.loading ? 'Loading…' : 'None yet'}</span>
        )}
        {can(user, 'agents.manage') && (
          <Button
            size="sm"
            variant="outline"
            icon={<ScanSearch className="size-3.5" />}
            className="ml-auto"
            disabled={scan.state !== 'idle'}
            onClick={() => void scan.start()}
          >
            {scan.state === 'starting'
              ? 'Starting…'
              : scan.state === 'scanning'
                ? 'Scanning…'
                : 'Scan now'}
          </Button>
        )}
      </div>
      {scan.problem && (
        <p role="alert" className="border-b border-line px-4 py-2 text-xs text-high">
          {scan.problem}
        </p>
      )}

      <ListToolbar
        search={files.text}
        onSearch={files.setText}
        placeholder="Search paths..."
        loading={files.loading}
        onRefresh={files.reload}
        paging={files.paging}
      />
      {files.problem && (
        <p role="alert" className="border-b border-line px-4 py-2 text-xs text-high">
          {files.problem}
        </p>
      )}
      {files.error ? (
        <p role="alert" className="px-4 py-6 text-sm text-high">
          {files.error}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <Table aria-label="Monitored files" aria-busy={files.loading} className="min-w-[56rem]">
            <THead>
              <tr>
                <Th>Path</Th>
                <Th>Permissions</Th>
                <Th>Owner</Th>
                <Th>Size</Th>
                <Th>Modified</Th>
                <Th>SHA-256</Th>
                <Th>
                  <span className="sr-only">Changes</span>
                </Th>
              </tr>
            </THead>
            <tbody>
              {status ? (
                <TableStatusRow colSpan={7} mono>
                  {status}
                </TableStatusRow>
              ) : (
                rows.map((file) => (
                  <Tr key={file.path}>
                    <Td className="max-w-[24rem] truncate font-mono text-xs" title={file.path}>
                      {file.path}
                    </Td>
                    <Td className="whitespace-nowrap font-mono text-xs">
                      {file.permissions ?? '—'}
                    </Td>
                    <Td className="whitespace-nowrap text-xs">
                      {file.user ?? '—'}
                      {file.group && <span className="text-muted"> : {file.group}</span>}
                    </Td>
                    <Td className="whitespace-nowrap text-xs">
                      {file.size === null ? '—' : formatBytes(file.size)}
                    </Td>
                    <Td className="whitespace-nowrap font-mono text-xs text-muted">
                      {file.mtime ? <RelativeTime value={file.mtime} /> : '—'}
                    </Td>
                    <Td className="font-mono text-xs text-muted" title={file.sha256 ?? undefined}>
                      {file.sha256 ? `${file.sha256.slice(0, 12)}…` : '—'}
                    </Td>
                    <Td className="whitespace-nowrap text-right">
                      <Link
                        to={`/fim?agent=${agentId}&path=${encodeURIComponent(file.path)}&range=30d`}
                        className="text-xs text-muted hover:text-accent hover:underline"
                      >
                        Show changes
                      </Link>
                    </Td>
                  </Tr>
                ))
              )}
            </tbody>
          </Table>
        </div>
      )}
    </div>
  );
};
