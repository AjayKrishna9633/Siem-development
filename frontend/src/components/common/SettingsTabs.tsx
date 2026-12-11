import React from 'react';
import { Navigate } from 'react-router';
import { ModuleTabs } from '@/components/ui/PageHeader.tsx';
import { useAuthStore } from '@/features/auth';
import { settingsPagesFor } from './settingsPages.ts';

// Tabs across the Settings pages this user can open; nothing when there is only one.
export const SettingsTabs: React.FC<{ className?: string }> = ({ className }) => {
  const user = useAuthStore((s) => s.user);
  const tabs = settingsPagesFor(user);
  return tabs.length > 1 ? <ModuleTabs tabs={tabs} className={className} /> : null;
};

// /settings opens the first Settings page this user can use.
export const SettingsHome: React.FC = () => {
  const user = useAuthStore((s) => s.user);
  const [first] = settingsPagesFor(user);
  return <Navigate to={first?.to ?? '/unauthorized'} replace />;
};
