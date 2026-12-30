import React from 'react';
import { useSearchParams } from 'react-router';
import { ShieldCheck } from 'lucide-react';
import { Table, THead, Th, Tr, Td } from '@/components/ui/Table.tsx';
import { Button } from '@/components/ui/Button.tsx';
import { CodeChip } from '@/components/ui/Badge.tsx';
import { EmptyState } from '@/components/ui/Misc.tsx';
import { Select } from '@/components/ui/Form.tsx';
import { ListToolbar } from '@/components/common/ListToolbar.tsx';
import { TableStatusRow } from '@/components/common/TableStatusRow.tsx';
import { RelativeTime } from '@/components/common/RelativeTime.tsx';
import type { AgentStatus } from '@/features/agents';
import { useAgentScaChecks, useAgentScaPolicies, useScaCheck } from '../hooks/useSca.ts';
import { useScoreHistory } from '../hooks/useScoreHistory.ts';
import { cisIds } from '../utils/sca.ts';
import { ScaCheckDrawer } from './ScaCheckDrawer.tsx';
import { ScaPolicyCard } from './ScaPolicyCard.tsx';
import { ScaResultBadge } from './ScaResultBadge.tsx';
import { ScaResultFilter } from './ScaResultFilter.tsx';
import { ScoreHistory } from './ScoreHistory.tsx';

const CHECK_ID = /^\d{1,10}$/;

interface IAgentScaPanelProps {
  agentId: string;
  // Wazuh keeps the last results of an agent that isn't connected, so they're shown with a note.
  agentStatus: AgentStatus;
}

// The agent detail page's Configuration assessment tab: the policies Wazuh's SCA assessed this
// agent against, and each policy's checks. Which policy and which check is open stay in the URL
// (`policy`, `check`) next to `tab=sca`, so a link reopens the same view.
export const AgentScaPanel: React.FC<IAgentScaPanelProps> = ({ agentId, agentStatus }) => {
  const [params, setParams] = useSearchParams();
  const policies = useAgentScaPolicies(agentId);
  const list = policies.data ?? [];
  const policy = list.find((p) => p.policyId === params.get('policy')) ?? list[0] ?? null;
  const checks = useAgentScaChecks(agentId, policy?.policyId ?? null);
  const scores = useScoreHistory(agentId, policy?.policyId ?? null);
  const rows = checks.data?.items ?? [];

  const checkParam = params.get('check');
  const checkId = checkParam && CHECK_ID.test(checkParam) ? Number(checkParam) : null;
  const open = useScaCheck(agentId, policy?.policyId ?? '', checkId, rows, !checks.loading);

  const setParam = (changes: Record<string, string | null>, replace: boolean) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(changes)) {
          if (value === null) next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      { replace },
    );

  if (policies.error) {
    return (
      <div className="space-y-3 p-4">
        <p role="alert" className="text-sm text-high">
          {policies.error}
        </p>
        <Button size="sm" variant="outline" onClick={policies.reload}>
          Try again
        </Button>
      </div>
    );
  }
  if (policies.loading && !policies.data) {
    return <p className="p-4 font-mono text-xs text-muted">LOADING...</p>;
  }
  if (!policy) {
    return (
      <div className="p-4">
        <EmptyState
          icon={<ShieldCheck className="size-6" />}
          title="No assessment results yet"
          description="Results appear after the agent's first SCA scan. It runs when the agent starts, then every 12 hours."
        />
      </div>
    );
  }

  const status = (() => {
    if (checks.loading && rows.length === 0) return 'LOADING...';
    if (rows.length === 0) {
      return checks.search || checks.result
        ? 'No checks match these filters'
        : 'This policy has no checks.';
    }
    return null;
  })();

  return (
    <div>
      {agentStatus !== 'active' && (
        <p role="status" className="border-b border-line bg-high/10 px-4 py-2 text-sm text-high">
          This agent is {agentStatus === 'pending' ? 'pending' : 'disconnected'}. These are the
          results of its last scan
          {policy.lastScanAt && (
            <>
              {' '}
              (<RelativeTime value={policy.lastScanAt} />)
            </>
          )}
          .
        </p>
      )}
      {list.length > 1 && (
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 text-sm">
          <label htmlFor="sca-policy" className="text-muted">
            Policy
          </label>
          <Select
            id="sca-policy"
            value={policy.policyId}
            onChange={(e) => setParam({ policy: e.target.value, check: null }, true)}
            className="min-w-72 max-w-full"
          >
            {list.map((p) => (
              <option key={p.policyId} value={p.policyId}>
                {p.name}
              </option>
            ))}
          </Select>
        </div>
      )}

      <ScaPolicyCard policy={policy} />
      <ScoreHistory view={scores} />

      <ListToolbar
        search={checks.text}
        onSearch={checks.setText}
        placeholder="Search checks..."
        loading={checks.loading}
        onRefresh={() => {
          policies.reload();
          checks.reload();
          scores.reload();
        }}
        paging={checks.paging}
      >
        <ScaResultFilter policy={policy} value={checks.result} onChange={checks.setResult} />
      </ListToolbar>
      {checks.problem && (
        <p role="alert" className="border-b border-line px-4 py-2 text-xs text-high">
          {checks.problem}
        </p>
      )}
      {checks.error ? (
        <div className="space-y-3 px-4 py-6">
          <p role="alert" className="text-sm text-high">
            {checks.error}
          </p>
          <Button size="sm" variant="outline" onClick={checks.reload}>
            Try again
          </Button>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table aria-label="Checks" aria-busy={checks.loading} className="min-w-[48rem]">
            <THead>
              <tr>
                <Th>ID</Th>
                <Th>Check</Th>
                <Th>Result</Th>
                <Th>CIS</Th>
              </tr>
            </THead>
            <tbody>
              {status ? (
                <TableStatusRow colSpan={4} mono={status === 'LOADING...'}>
                  {status}
                </TableStatusRow>
              ) : (
                rows.map((check) => {
                  const select = () => setParam({ check: String(check.id) }, false);
                  const cis = cisIds(check);
                  return (
                    <Tr
                      key={check.id}
                      tabIndex={0}
                      selected={check.id === checkId}
                      onClick={select}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          select();
                        }
                      }}
                      className="cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                    >
                      <Td className="whitespace-nowrap font-mono text-xs text-muted">{check.id}</Td>
                      <Td className="max-w-[36rem] text-sm">{check.title}</Td>
                      <Td className="whitespace-nowrap">
                        <ScaResultBadge result={check.result} />
                      </Td>
                      <Td className="whitespace-nowrap">
                        {cis.length === 0 ? (
                          <span className="text-muted">—</span>
                        ) : (
                          <span className="flex items-center gap-1">
                            <CodeChip>{cis[0]}</CodeChip>
                            {cis.length > 1 && (
                              <span className="text-xs text-muted">+{cis.length - 1}</span>
                            )}
                          </span>
                        )}
                      </Td>
                    </Tr>
                  );
                })
              )}
            </tbody>
          </Table>
        </div>
      )}

      {checkId !== null && (
        <ScaCheckDrawer
          check={open.check}
          loading={open.loading}
          error={open.error}
          onClose={() => setParam({ check: null }, false)}
        />
      )}
    </div>
  );
};
