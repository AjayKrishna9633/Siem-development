import React from 'react';
import { Routes, Route, Navigate } from 'react-router';
import {
  useAuthStore,
  ProtectedRoute,
  homePathFor,
  Login,
  Setup,
  AcceptInvite,
  ForgotPassword,
  ResetPassword,
} from '@/features/auth';
import { DashboardPage } from '@/features/dashboard';
import { AuditLogsPage } from '@/features/audit';
import { AddAgentPage, AgentDetailPage, AgentsPage } from '@/features/agents';
import { EventsPage } from '@/features/events';
import { AlertsPage } from '@/features/alerts';
import { FimPage } from '@/features/fim';
import { MitrePage } from '@/features/mitre';
import { RulesPage } from '@/features/rules';
import { HuntPage } from '@/features/hunt';
import { MalwarePage } from '@/features/malware';
import { AlertSettingsPage } from '@/features/alert-settings';
import { EmailSettingsPage } from '@/features/email-settings';
import { FimSettingsPage } from '@/features/fim-settings';
import { SettingsHome } from '@/components/common/SettingsTabs.tsx';
import { AppShell } from './layout/AppShell.tsx';
import { Unauthorized } from '@/pages/Unauthorized.tsx';
import { UserManagement } from '@/pages/settings/UserManagement.tsx';
import { InviteUser } from '@/pages/settings/InviteUser.tsx';
import { Profile } from '@/pages/settings/Profile.tsx';

const RootRedirect: React.FC = () => {
  const { user, isAuthenticated } = useAuthStore();
  if (!isAuthenticated || !user) return <Navigate to="/login" replace />;
  return <Navigate to={homePathFor(user)} replace />;
};

const CanManageUsers: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <ProtectedRoute permission="users.manage">{children}</ProtectedRoute>
);

export const AppRoutes: React.FC = () => (
  <Routes>
    <Route path="/login" element={<Login />} />
    <Route path="/setup" element={<Setup />} />
    <Route path="/accept-invite" element={<AcceptInvite />} />
    <Route path="/forgot-password" element={<ForgotPassword />} />
    <Route path="/reset-password" element={<ResetPassword />} />

    <Route
      element={
        <ProtectedRoute>
          <AppShell />
        </ProtectedRoute>
      }
    >
      <Route
        path="/dashboard"
        element={
          <ProtectedRoute permission="agents.view">
            <ProtectedRoute permission="alerts.view">
              <DashboardPage />
            </ProtectedRoute>
          </ProtectedRoute>
        }
      />
      <Route path="/profile" element={<Profile />} />
      <Route
        path="/users"
        element={
          <CanManageUsers>
            <UserManagement />
          </CanManageUsers>
        }
      />
      <Route
        path="/users/new"
        element={
          <CanManageUsers>
            <InviteUser />
          </CanManageUsers>
        }
      />
      <Route
        path="/audit"
        element={
          <ProtectedRoute permission="audit.view">
            <AuditLogsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/alerts"
        element={
          <ProtectedRoute permission="alerts.view">
            <AlertsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/events"
        element={
          <ProtectedRoute permission="alerts.view">
            <EventsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/fim"
        element={
          <ProtectedRoute permission="alerts.view">
            <FimPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/malware"
        element={
          <ProtectedRoute permission="alerts.view">
            <MalwarePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/mitre"
        element={
          <ProtectedRoute permission="alerts.view">
            <MitrePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/rules"
        element={
          <ProtectedRoute permission="alerts.view">
            <RulesPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/hunt"
        element={
          <ProtectedRoute permission="alerts.view">
            <HuntPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/agents"
        element={
          <ProtectedRoute permission="agents.view">
            <AgentsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/agents/new"
        element={
          <ProtectedRoute permission="agents.manage">
            <AddAgentPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/agents/:id"
        element={
          <ProtectedRoute permission="agents.view">
            <AgentDetailPage />
          </ProtectedRoute>
        }
      />
      <Route path="/settings" element={<SettingsHome />} />
      <Route
        path="/settings/file-integrity"
        element={
          <ProtectedRoute permission="agents.manage">
            <FimSettingsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings/email"
        element={
          <ProtectedRoute permission="settings.manage">
            <EmailSettingsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/settings/alerts"
        element={
          <ProtectedRoute permission="settings.manage">
            <AlertSettingsPage />
          </ProtectedRoute>
        }
      />
      <Route path="/unauthorized" element={<Unauthorized />} />
    </Route>

    <Route path="/" element={<RootRedirect />} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>
);
