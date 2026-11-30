import { LocalTime } from '@/components/common/LocalTime.tsx';
import { ClippedText as Clipped } from './ClippedText.tsx';
import { formatBytes, orDash } from '../../utils/inventory.ts';
import type {
  IAgentProcess,
  IHotfix,
  IInstalledPackage,
  IOpenPort,
} from '../../types/inventory.types.ts';
import type { IColumn } from './InventoryListTab.tsx';

const mono = 'font-mono text-xs';

const endpoint = (ip: string | null, port: number | null): string =>
  ip === null && port === null ? orDash(null) : `${ip ?? '*'}:${port ?? '*'}`;

export const PACKAGE_COLUMNS: IColumn<IInstalledPackage>[] = [
  { header: 'Name', cell: (p) => p.name, className: 'font-medium' },
  { header: 'Version', cell: (p) => orDash(p.version), className: mono },
  { header: 'Architecture', cell: (p) => orDash(p.architecture), className: mono },
  { header: 'Format', cell: (p) => orDash(p.format), className: mono },
  { header: 'Vendor', cell: (p) => <Clipped text={p.vendor} /> },
  // rpm gives no time zone: the browser reads it as local time, which is what the agent meant.
  { header: 'Installed', cell: (p) => <LocalTime value={p.installedAt} format="date" /> },
];

export const PORT_COLUMNS: IColumn<IOpenPort>[] = [
  { header: 'Protocol', cell: (p) => orDash(p.protocol), className: mono },
  { header: 'Local address', cell: (p) => endpoint(p.localIp, p.localPort), className: mono },
  { header: 'Remote address', cell: (p) => endpoint(p.remoteIp, p.remotePort), className: mono },
  { header: 'State', cell: (p) => orDash(p.state) },
  {
    header: 'Process',
    cell: (p) => (p.process ? `${p.process}${p.pid ? ` (${p.pid})` : ''}` : orDash(p.pid)),
  },
];

export const PROCESS_COLUMNS: IColumn<IAgentProcess>[] = [
  { header: 'PID', cell: (p) => p.pid, className: mono },
  { header: 'Name', cell: (p) => orDash(p.name), className: 'font-medium' },
  // Windows reports no user or state for processes.
  { header: 'User', cell: (p) => orDash(p.user) },
  { header: 'State', cell: (p) => orDash(p.state), className: mono },
  { header: 'Memory', cell: (p) => formatBytes(p.residentBytes), className: mono },
  { header: 'Started', cell: (p) => <LocalTime value={p.startedAt} /> },
  {
    header: 'Command',
    cell: (p) => <Clipped text={[p.command, p.args].filter(Boolean).join(' ') || null} />,
    className: mono,
  },
];

export const HOTFIX_COLUMNS: IColumn<IHotfix>[] = [
  { header: 'Update', cell: (h) => h.id, className: mono },
  { header: 'Reported', cell: (h) => <LocalTime value={h.scannedAt} /> },
];
