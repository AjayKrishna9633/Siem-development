import type { ITab } from '@/components/ui/PageHeader.tsx';
import { can } from '@/features/auth';
import type { IUser, Permission } from '@/features/auth/types/auth.types.ts';

// The Settings pages and who may open each. File integrity is agents.manage, not settings.manage:
// it changes what every agent watches.
const SETTINGS_PAGES: (ITab & { permission: Permission })[] = [
  { label: 'Email', to: '/settings/email', permission: 'settings.manage' },
  { label: 'Alerts', to: '/settings/alerts', permission: 'settings.manage' },
  { label: 'File integrity', to: '/settings/file-integrity', permission: 'agents.manage' },
];

export const settingsPagesFor = (user: IUser | null | undefined): ITab[] =>
  SETTINGS_PAGES.filter((page) => can(user, page.permission)).map(({ label, to }) => ({
    label,
    to,
  }));
