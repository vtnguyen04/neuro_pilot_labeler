import React from 'react';
import { cn } from '../../lib/cn';

interface KbdProps {
  children: React.ReactNode;
  className?: string;
}

export const Kbd: React.FC<KbdProps> = ({ children, className }) => (
  <kbd
    className={cn(
      'inline-flex items-center justify-center min-w-[22px] px-1.5 py-0.5 rounded bg-[#101114] border border-white/[0.14] text-[13px] font-mono leading-none text-zinc-300 shadow-[inset_0_-1px_0_rgba(255,255,255,0.06)]',
      className
    )}
  >
    {children}
  </kbd>
);
