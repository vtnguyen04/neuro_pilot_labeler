import { Keyboard } from 'lucide-react';
import React from 'react';
import { Kbd } from './Kbd';
import { ModalShell } from './ModalShell';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const GROUPS: { title: string; items: { keys: string[]; label: string }[] }[] = [
  {
    title: 'Navigation & Frame',
    items: [
      { keys: ['A', '←'], label: 'Previous frame' },
      { keys: ['D', '→'], label: 'Next frame' },
      { keys: ['S', 'Ctrl+S'], label: 'Save annotations' },
      { keys: ['P'], label: 'Copy previous frame' },
      { keys: ['F'], label: 'Toggle filmstrip' },
      { keys: ['Shift+X'], label: 'Delete frame' },
    ],
  },
  {
    title: 'Tools',
    items: [
      { keys: ['V'], label: 'Select / move / resize' },
      { keys: ['B', 'Q'], label: 'Draw 2D bounding box' },
      { keys: ['L'], label: 'Draw lane polyline' },
      { keys: ['G'], label: 'Draw semantic polygon' },
      { keys: ['T', 'W'], label: 'Edit ego trajectory' },
    ],
  },
  {
    title: 'Editing & Selection',
    items: [
      { keys: ['Ctrl+Z'], label: 'Undo edit' },
      { keys: ['Ctrl+Y'], label: 'Redo (or Ctrl+Shift+Z)' },
      { keys: ['Del'], label: 'Delete selected object' },
      { keys: ['C', 'Dbl-Click'], label: 'Change box class / Clear path' },
      { keys: ['Shift+Drag'], label: 'Draw nested box inside box' },
      { keys: ['Enter'], label: 'Finish draft lane / area' },
      { keys: ['Esc'], label: 'Cancel draft or deselect' },
    ],
  },
  {
    title: 'Canvas & Templates',
    items: [
      { keys: ['Wheel'], label: 'Zoom toward cursor' },
      { keys: ['Space'], label: 'Hold + drag to pan' },
      { keys: ['0'], label: 'Reset zoom to fit' },
      { keys: ['1–7'], label: 'Maneuver spline (Path)' },
      { keys: ['?'], label: 'Toggle shortcuts guide' },
    ],
  },
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ open, onClose }) => (
  <ModalShell
    open={open}
    onClose={onClose}
    title="Keyboard Shortcuts"
    subtitle="All studio hotkeys pause automatically while typing in inputs or dialogs."
    icon={<Keyboard className="w-4 h-4 text-blue-400" />}
    maxWidthClass="max-w-2xl"
  >
    <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-5">
      {GROUPS.map((group) => (
        <div key={group.title} className="space-y-2.5">
          <h3 className="text-[13px] font-semibold text-zinc-400 uppercase tracking-wider">
            {group.title}
          </h3>
          <div className="rounded-lg bg-[#101114] border border-white/[0.07] divide-y divide-white/[0.06]">
            {group.items.map((row) => (
              <div
                key={row.label}
                className="px-3 py-2 flex items-center justify-between gap-3 text-[13px]"
              >
                <span className="text-zinc-300">{row.label}</span>
                <div className="flex items-center gap-1 shrink-0">
                  {row.keys.map((k, idx) => (
                    <React.Fragment key={k}>
                      {idx > 0 && <span className="text-zinc-600">/</span>}
                      <Kbd>{k}</Kbd>
                    </React.Fragment>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  </ModalShell>
);
