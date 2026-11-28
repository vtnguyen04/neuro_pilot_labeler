import { clsx, type ClassValue } from 'clsx';
import {
  ArrowLeft,
  BarChart3,
  Crosshair,
  FolderKanban,
  History,
  Layers,
  Navigation,
} from 'lucide-react';
import React from 'react';
import { NavLink, useParams } from 'react-router-dom';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const Sidebar: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const projectId = id;

  const globalItems = [{ icon: FolderKanban, label: 'Projects', path: '/' }];

  const projectItems = [
    { icon: Layers, label: 'Dataset', path: `/dataset/${projectId}` },
    { icon: Crosshair, label: 'Annotate Studio', path: `/annotate/${projectId}` },
    { icon: BarChart3, label: 'Analytics', path: `/analytics/${projectId}` },
    { icon: History, label: 'Versions & Export', path: `/versions/${projectId}` },
  ];

  return (
    <aside className="w-60 shrink-0 bg-[#11151d] border-r border-white/10 flex flex-col h-full">
      <div className="h-16 px-5 border-b border-white/10 flex items-center gap-3">
        <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center shadow-sm">
          <Navigation className="w-4 h-4 text-white" />
        </div>
        <div className="min-w-0">
          <div className="text-base font-semibold tracking-tight text-white leading-tight">
            NeuroPilot
          </div>
          <div className="text-[13px] text-slate-400 leading-tight">Annotation Studio</div>
        </div>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1.5">
        {projectId && (
          <NavLink
            to="/"
            className="flex items-center gap-2.5 px-3 py-2 mb-4 rounded-lg border border-white/10 bg-[#171c27] text-[13px] font-medium text-slate-300 hover:text-white hover:border-white/20 transition-colors"
          >
            <ArrowLeft className="w-4 h-4 text-slate-400" />
            <span>All Projects</span>
          </NavLink>
        )}

        {(projectId ? projectItems : globalItems).map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
                isActive
                  ? 'bg-blue-600/15 text-blue-300 border border-blue-500/30'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-white/5 border border-transparent'
              )
            }
          >
            <item.icon className="w-4 h-4 shrink-0" />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="px-5 py-4 border-t border-white/10 text-[13px] text-slate-500">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-500" />
          <span className="text-slate-400">Self-Driving Suite</span>
        </div>
        <p className="mt-1 font-mono text-slate-500">v3.0 Studio</p>
      </div>
    </aside>
  );
};
