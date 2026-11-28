import React from 'react';
import { Sidebar } from './Sidebar';

interface MainLayoutProps {
  children: React.ReactNode;
  inspector?: React.ReactNode;
}

export const MainLayout: React.FC<MainLayoutProps> = ({ children, inspector }) => (
  <div className="flex h-screen bg-[#0a0b0d] text-zinc-100 overflow-hidden">
    <Sidebar />
    <main className="flex-1 relative flex flex-col min-w-0 overflow-hidden bg-[#0a0b0d]">
      <div className="flex-1 overflow-y-auto studio-scrollbar">{children}</div>
    </main>
    {inspector && (
      <aside className="w-[300px] shrink-0 border-l border-white/[0.08] bg-[#14161a] p-4 overflow-y-auto studio-scrollbar">
        {inspector}
      </aside>
    )}
  </div>
);
