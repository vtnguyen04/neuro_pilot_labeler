import React from 'react';

interface FlywheelScoreBadgesProps {
  errorScore: number;
  uncertaintyScore: number;
  sampleWeight?: number;
}

export const FlywheelScoreBadges: React.FC<FlywheelScoreBadgesProps> = ({
  errorScore,
  uncertaintyScore,
  sampleWeight = 1,
}) => (
  <div className="flex flex-wrap gap-1">
    {errorScore > 0 && (
      <span className="px-1.5 py-0.5 rounded bg-black/80 border border-rose-500/40 text-rose-300 font-mono num text-[13px]">
        Err {errorScore.toFixed(2)}
      </span>
    )}
    {uncertaintyScore > 0 && (
      <span className="px-1.5 py-0.5 rounded bg-black/80 border border-amber-500/40 text-amber-300 font-mono num text-[13px]">
        Unc {uncertaintyScore.toFixed(2)}
      </span>
    )}
    {sampleWeight > 1.05 && (
      <span className="px-1.5 py-0.5 rounded bg-black/80 border border-blue-500/40 text-blue-300 font-mono num text-[13px]">
        {sampleWeight.toFixed(1)}×
      </span>
    )}
  </div>
);

interface FlywheelFlagChipsProps {
  flags: string[];
  max?: number;
}

export const FlywheelFlagChips: React.FC<FlywheelFlagChipsProps> = ({ flags, max = 3 }) => {
  if (!flags.length) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {flags.slice(0, max).map((flag) => (
        <span
          key={flag}
          className="px-1.5 py-0.5 rounded bg-white/[0.05] border border-white/[0.08] font-mono text-[13px] text-zinc-300"
        >
          {flag}
        </span>
      ))}
    </div>
  );
};
