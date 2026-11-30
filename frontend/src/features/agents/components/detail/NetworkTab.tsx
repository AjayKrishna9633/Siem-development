import React, { useCallback } from 'react';
import { Table, THead, Th, Tr, Td } from '@/components/ui/Table.tsx';
import { TableStatusRow } from '@/components/common/TableStatusRow.tsx';
import { useRemote } from '@/hooks/useRemote.ts';
import { agentsService } from '../../api/agentsApi.ts';
import { formatBytes, orDash } from '../../utils/inventory.ts';
import type { INetworkInterface } from '../../types/inventory.types.ts';

const COLUMNS = ['Interface', 'Type', 'State', 'MAC', 'Addresses', 'Gateway', 'Received', 'Sent'];

const gateways = (iface: INetworkInterface): string =>
  orDash(
    iface.protocols
      .map((p) => p.gateway)
      .filter(Boolean)
      .join(', ') || null,
  );

export const NetworkTab: React.FC<{ wazuhId: string }> = ({ wazuhId }) => {
  const fetchNetwork = useCallback(() => agentsService.network(wazuhId), [wazuhId]);
  const { data, loading, error } = useRemote(fetchNetwork, "Couldn't load the network.");
  const interfaces = data?.interfaces ?? [];

  if (error) {
    return (
      <p role="alert" className="px-4 py-6 text-sm text-high">
        {error}
      </p>
    );
  }

  return (
    <div>
      {data?.truncated && (
        <p className="border-b border-line px-4 py-2 text-xs text-muted">
          This agent reported more network entries than SIEMple shows, so some are missing.
        </p>
      )}
      <Table aria-label="network" aria-busy={loading} className="min-w-[56rem]">
        <THead>
          <tr>
            {COLUMNS.map((c) => (
              <Th key={c}>{c}</Th>
            ))}
          </tr>
        </THead>
        <tbody>
          {interfaces.length === 0 ? (
            <TableStatusRow colSpan={COLUMNS.length} mono>
              {loading ? 'LOADING...' : 'No network interfaces reported'}
            </TableStatusRow>
          ) : (
            interfaces.map((iface) => (
              <Tr key={iface.name}>
                <Td>
                  <div className="font-medium">{iface.name}</div>
                  {iface.adapter && <div className="text-xs text-muted">{iface.adapter}</div>}
                </Td>
                <Td>{orDash(iface.type)}</Td>
                <Td>{orDash(iface.state)}</Td>
                <Td className="font-mono text-xs">{orDash(iface.mac)}</Td>
                <Td className="font-mono text-xs">
                  {iface.addresses.length === 0
                    ? orDash(null)
                    : iface.addresses.map((a) => (
                        <div key={a.address}>
                          {a.address}
                          {a.netmask && <span className="text-muted"> / {a.netmask}</span>}
                        </div>
                      ))}
                </Td>
                <Td className="font-mono text-xs">{gateways(iface)}</Td>
                <Td className="font-mono text-xs">{formatBytes(iface.rx.bytes)}</Td>
                <Td className="font-mono text-xs">{formatBytes(iface.tx.bytes)}</Td>
              </Tr>
            ))
          )}
        </tbody>
      </Table>
    </div>
  );
};
