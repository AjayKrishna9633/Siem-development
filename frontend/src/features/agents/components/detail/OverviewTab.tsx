import React, { useCallback } from 'react';
import { Cpu, MonitorCog } from 'lucide-react';
import { Panel, PanelHeader } from '@/components/ui/Panel.tsx';
import { Meter } from '@/components/ui/Misc.tsx';
import { LocalTime } from '@/components/common/LocalTime.tsx';
import { useRemote } from '@/hooks/useRemote.ts';
import { agentsService } from '../../api/agentsApi.ts';
import { formatBytes, orDash } from '../../utils/inventory.ts';
import type { IAgentHardware, IAgentOs } from '../../types/inventory.types.ts';
import { Facts, type IFact } from './Facts.tsx';
import { NoInventory } from './NoInventory.tsx';

const hardwareFacts = (hw: IAgentHardware): IFact[] => [
  { label: 'Processor', value: orDash(hw.cpuName) },
  {
    label: 'Cores',
    value:
      hw.cpuCores === null
        ? orDash(null)
        : `${hw.cpuCores}${hw.cpuMhz ? ` at ${hw.cpuMhz} MHz` : ''}`,
  },
  { label: 'Memory', value: formatBytes(hw.ramTotalBytes) },
  {
    label: 'Memory in use',
    value:
      hw.ramUsagePercent === null ? (
        orDash(null)
      ) : (
        <div className="space-y-1">
          <span>
            {hw.ramUsagePercent}% ({formatBytes(hw.ramFreeBytes)} free)
          </span>
          <Meter value={hw.ramUsagePercent} max={100} className="max-w-48" />
        </div>
      ),
  },
  { label: 'Board serial', value: orDash(hw.boardSerial), mono: true },
];

const osFacts = (os: IAgentOs): IFact[] => {
  const facts: IFact[] = [
    { label: 'Name', value: orDash(os.name) },
    { label: 'Version', value: orDash(os.version) },
  ];
  // Windows has a build and a display version (25H2); Linux and macOS have a kernel instead.
  if (os.family === 'windows') {
    facts.push({ label: 'Release', value: orDash(os.displayVersion) });
    facts.push({ label: 'Build', value: orDash(os.build), mono: true });
  } else {
    facts.push({
      label: 'Kernel',
      value: orDash([os.kernelName, os.kernelRelease].filter(Boolean).join(' ') || null),
      mono: true,
    });
  }
  facts.push({ label: 'Architecture', value: orDash(os.architecture), mono: true });
  facts.push({ label: 'Hostname', value: orDash(os.hostname), mono: true });
  return facts;
};

export const OverviewTab: React.FC<{ wazuhId: string }> = ({ wazuhId }) => {
  const fetchOverview = useCallback(
    () => Promise.all([agentsService.hardware(wazuhId), agentsService.os(wazuhId)]),
    [wazuhId],
  );
  const { data, loading, error } = useRemote(fetchOverview, "Couldn't load the overview.");

  if (error) {
    return (
      <p role="alert" className="px-4 py-6 text-sm text-high">
        {error}
      </p>
    );
  }
  if (loading && !data)
    return <p className="px-4 py-12 text-center font-mono text-xs text-muted">LOADING...</p>;

  const [hardware, os] = data ?? [null, null];
  if (!hardware && !os) return <NoInventory />;
  const scannedAt = hardware?.scannedAt ?? os?.scannedAt ?? null;

  return (
    <div className="space-y-4 p-4">
      <p className="text-xs text-muted">
        Reported by the agent <LocalTime value={scannedAt} />. Wazuh refreshes this about once an
        hour.
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel as="div">
          <PanelHeader title="Hardware" icon={<Cpu className="size-3.5" />} />
          {hardware ? <Facts facts={hardwareFacts(hardware)} /> : <NoInventory compact />}
        </Panel>
        <Panel as="div">
          <PanelHeader title="Operating system" icon={<MonitorCog className="size-3.5" />} />
          {os ? <Facts facts={osFacts(os)} /> : <NoInventory compact />}
        </Panel>
      </div>
    </div>
  );
};
