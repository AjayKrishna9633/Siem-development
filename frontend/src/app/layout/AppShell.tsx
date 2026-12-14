import React from 'react';
import { Outlet } from 'react-router';
import { SideNav } from './SideNav.tsx';
import { TopNavBar } from './TopNavBar.tsx';

export const AppShell: React.FC = () => (
  <div className="flex min-h-screen bg-canvas">
    <SideNav />
    <div className="flex min-w-0 flex-1 flex-col">
      <TopNavBar />
      <main className="min-w-0 flex-1">
        <Outlet />
      </main>
    </div>
  </div>
);
