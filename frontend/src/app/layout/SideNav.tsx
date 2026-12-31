import React from 'react';
import { Link, NavLink } from 'react-router';
import {
  Bug,
  Crosshair,
  FileDiff,
  Grid3x3,
  LayoutDashboard,
  MonitorSmartphone,
  Radar,
  ScrollText,
  Settings,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useAuthStore, can, type Permission } from '@/features/auth';
import { cn } from '@/lib/cn.ts';
import { SvgIcon } from '@/components/ui/Misc.tsx';
import { settingsPagesFor } from '@/components/common/settingsPages.ts';
import logoShield from '@/assets/icons/logo-shield.svg';

interface INavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  // All of them are needed.
  permissions: Permission[];
}

// The modules. Alerts and Events sit in the header (TopNavBar), as in the Figma design.
// Each group is separated by a divider in the rail.
const GROUPS: INavItem[][] = [
  [
    {
      label: 'Dashboard',
      to: '/dashboard',
      icon: LayoutDashboard,
      permissions: ['agents.view', 'alerts.view'],
    },
    { label: 'Detection rules', to: '/rules', icon: Radar, permissions: ['alerts.view'] },
    { label: 'Threat hunting', to: '/hunt', icon: Crosshair, permissions: ['alerts.view'] },
    { label: 'MITRE ATT&CK', to: '/mitre', icon: Grid3x3, permissions: ['alerts.view'] },
    { label: 'File integrity', to: '/fim', icon: FileDiff, permissions: ['alerts.view'] },
    { label: 'Malware', to: '/malware', icon: Bug, permissions: ['alerts.view'] },
  ],
  [
    { label: 'Agents', to: '/agents', icon: MonitorSmartphone, permissions: ['agents.view'] },
    { label: 'Users', to: '/users', icon: Users, permissions: ['users.manage'] },
    { label: 'Audit Log', to: '/audit', icon: ScrollText, permissions: ['audit.view'] },
  ],
];

const RailLink: React.FC<{ label: string; to: string; icon: LucideIcon }> = ({
  label,
  to,
  icon: Icon,
}) => (
  <NavLink
    to={to}
    aria-label={label}
    className={({ isActive }) =>
      cn(
        'group relative flex h-10 w-full items-center justify-center border-l-2 transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent/70',
        isActive
          ? 'border-ink bg-line-strong/40 text-ink'
          : 'border-transparent text-muted hover:bg-line-strong/40 hover:text-ink',
      )
    }
  >
    <Icon className="size-5" strokeWidth={1.75} />
    <span
      aria-hidden
      className="pointer-events-none invisible absolute left-full ml-2 whitespace-nowrap rounded border border-line-strong bg-surface px-2 py-1 text-xs text-ink shadow-lg shadow-black/50 group-hover:visible group-focus-visible:visible"
    >
      {label}
    </span>
  </NavLink>
);

export const SideNav: React.FC = () => {
  const user = useAuthStore((s) => s.user);
  const groups = GROUPS.map((group) =>
    group.filter((item) => item.permissions.every((p) => can(user, p))),
  ).filter((group) => group.length > 0);

  return (
    <aside className="sticky top-0 z-50 flex h-screen w-12 shrink-0 sm:w-16 flex-col border-r border-line-strong/60 bg-raised">
      <div className="flex h-16 shrink-0 items-center justify-center border-b border-line-strong">
        <Link
          to="/"
          aria-label="SIEMple home"
          className="flex size-8 items-center justify-center rounded-sm border border-accent/50 bg-accent/20 text-accent"
        >
          <SvgIcon src={logoShield} width={14} height={17} />
        </Link>
      </div>

      <nav aria-label="Main" className="flex flex-1 flex-col px-1 py-4 sm:px-2">
        {groups.map((group, i) => (
          <div key={group[0]!.to} className="flex flex-col gap-1">
            {i > 0 && <span className="mx-auto my-2 h-px w-4 bg-line-strong" />}
            {group.map((item) => (
              <RailLink key={item.to} {...item} />
            ))}
          </div>
        ))}
        {settingsPagesFor(user).length > 0 && (
          <div className="mt-auto">
            <RailLink label="Settings" to="/settings" icon={Settings} />
          </div>
        )}
      </nav>
    </aside>
  );
};
