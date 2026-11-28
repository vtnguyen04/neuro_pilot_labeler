import {
  ArrowLeft,
  BarChart3,
  Cpu,
  Crosshair,
  FolderKanban,
  History,
  Layers,
  Navigation,
} from 'lucide-react';
import React from 'react';
import { NavLink, useParams } from 'react-router-dom';
import { cn } from '../../lib/cn';

export const Sidebar: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const projectId = id;

  const globalItems = [{ icon: FolderKanban, label: 'Projects', path: '/' }];

  const projectItems = [
    { icon: Layers, label: 'Dataset', path: `/dataset/${projectId}` },
    { icon: Crosshair, label: 'Annotate Studio', path: `/annotate/${projectId}` },
    { icon: Cpu, label: 'Data Engine', path: `/flywheel/${projectId}` },
    { icon: BarChart3, label: 'Analytics', path: `/analytics/${projectId}` },
    { icon: History, label: 'Versions & Export', path: `/versions/${projectId}` },
  ];

  return (
    <aside className="w-[224px] shrink-0 bg-[#101114] border-r border-white/[0.08] flex flex-col h-full">
      <div className="h-14 px-4 border-b border-white/[0.08] flex items-center gap-2.5">
        <div className="w-7 h-7 rounded-lg bg-blue-600 flex items-center justify-center shrink-0">
          <Navigation className="w-3.5 h-3.5 text-white" />
        </div>
        <div className="min-w-0">
          <div className="text-[14px] font-semibold tracking-tight text-zinc-100 leading-tight">
            NeuroPilot
          </div>
          <div className="text-[13px] text-zinc-500 leading-tight">Labeler Studio</div>
        </div>
      </div>

      <nav className="flex-1 px-2.5 py-3 space-y-1">
        {projectId && (
          <NavLink
            to="/"
            className="flex items-center gap-2 px-2.5 py-1.5 mb-3 rounded-lg border border-white/[0.08] bg-[#14161a] text-[13px] font-medium text-zinc-300 hover:text-zinc-100 hover:border-white/[0.16] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-zinc-400" />
            <span>All Projects</span>
          </NavLink>
        )}

        {(projectId ? projectItems : globalItems).map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            end={item.path === '/'}
            className={({ isActive }) =>
              cn(
                'relative flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors',
                isActive
                  ? 'bg-[#1b1e24] text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05]'
              )
            }
          >
            {({ isActive }) => (
              <>
                {isActive && (
                  <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-blue-500" />
                )}
                <item.icon className={cn('w-4 h-4 shrink-0', isActive ? 'text-blue-400' : '')} />
                <span className="truncate">{item.label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="px-4 py-3 border-t border-white/[0.08] text-[13px] text-zinc-500 flex items-center justify-between">
        <span>Workstation</span>
        <span className="font-mono text-zinc-400">v3.1</span>
      </div>
    </aside>
  );
};
