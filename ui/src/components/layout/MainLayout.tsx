import React from 'react';
import { Sidebar } from './Sidebar';

interface MainLayoutProps {
  children: React.ReactNode;
  inspector?: React.ReactNode;
}

export const MainLayout: React.FC<MainLayoutProps> = ({ children, inspector }) => (
  <div className="flex h-screen bg-[#0b0d12] text-slate-100 overflow-hidden">
    <Sidebar />
    <main className="flex-1 relative flex flex-col overflow-hidden bg-[#0b0d12]">
      <div className="flex-1 overflow-y-auto studio-scrollbar">{children}</div>
    </main>
    {inspector && (
      <aside className="w-80 shrink-0 border-l border-white/10 bg-[#11151d] p-5 overflow-y-auto studio-scrollbar">
        {inspector}
      </aside>
    )}
  </div>
);
