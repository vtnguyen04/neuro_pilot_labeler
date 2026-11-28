import {
  Activity,
  ArrowLeft,
  BarChart3,
  Box,
  GitBranch,
  Hexagon,
  Route,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { API } from '../api';
import { MainLayout } from '../components/layout/MainLayout';
import { getClassColor, getLaneColor, getPolygonColor } from '../theme/tokens';
import { AnalyticsData } from '../types';

const TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: '#11151d',
  border: '1px solid rgba(255,255,255,0.14)',
  borderRadius: '8px',
  fontSize: '13px',
  color: '#f1f5f9',
};

export const AnalyticsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const projectId = id ? parseInt(id, 10) : 1;
  const navigate = useNavigate();

  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    API.labels
      .getAnalytics(projectId)
      .then(setData)
      .catch((err) => console.error('Analytics load failed', err))
      .finally(() => setLoading(false));
  }, [projectId]);

  if (loading) {
    return (
      <MainLayout>
        <div className="h-full flex items-center justify-center text-sm text-slate-400">
          Computing dataset statistics...
        </div>
      </MainLayout>
    );
  }

  if (!data) return null;

  const progress = data.total_samples > 0 ? (data.labeled_samples / data.total_samples) * 100 : 0;
  const pieData = [
    { name: 'Labeled', value: data.labeled_samples },
    { name: 'Unlabeled', value: Math.max(0, data.total_samples - data.labeled_samples) },
  ];

  const kpis = [
    {
      label: '2D Objects',
      value: data.total_bboxes.toLocaleString(),
      sub: `${(data.total_bboxes / Math.max(1, data.labeled_samples)).toFixed(1)} avg / labeled frame`,
      icon: Box,
      accent: 'text-blue-400',
    },
    {
      label: 'Lane Polylines',
      value: (data.total_polylines ?? 0).toLocaleString(),
      sub: `Across ${data.samples_with_lanes ?? 0} frames`,
      icon: GitBranch,
      accent: 'text-sky-400',
    },
    {
      label: 'Drivable Polygons',
      value: (data.total_polygons ?? 0).toLocaleString(),
      sub: `Across ${data.samples_with_polygons ?? 0} frames`,
      icon: Hexagon,
      accent: 'text-cyan-400',
    },
    {
      label: 'Ego Waypoints',
      value: data.total_waypoints.toLocaleString(),
      sub: `Across ${data.samples_with_waypoints} frames`,
      icon: Route,
      accent: 'text-emerald-400',
    },
  ];

  return (
    <MainLayout>
      <div className="p-8 space-y-6 max-w-[1500px] mx-auto">
        <header className="flex flex-wrap justify-between items-center gap-4 pb-5 border-b border-white/10">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigate(`/dataset/${projectId}`)}
              className="p-2 rounded-lg border border-white/10 bg-[#171c27] text-slate-300 hover:text-white"
              aria-label="Back to dataset"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h1 className="text-2xl font-semibold text-white flex items-center gap-2.5">
                <BarChart3 className="w-6 h-6 text-blue-400" />
                Self-Driving Dataset Analytics
              </h1>
              <p className="text-sm text-slate-400 mt-0.5">
                Multi-layer balance across perception boxes, lane topology, drivable regions, and
                driving context.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-6 text-right">
            <div>
              <div className="text-[13px] text-slate-400">Coverage</div>
              <div className="text-xl font-semibold font-mono text-emerald-400">
                {progress.toFixed(1)}%
              </div>
            </div>
            <div className="w-px h-9 bg-white/10" />
            <div>
              <div className="text-[13px] text-slate-400">Total Frames</div>
              <div className="text-xl font-semibold font-mono text-white">
                {data.total_samples.toLocaleString()}
              </div>
            </div>
          </div>
        </header>

        {/* 4 Multi-Task KPI Cards */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {kpis.map((item) => (
            <div key={item.label} className="studio-card p-5 space-y-2">
              <div className="flex items-center justify-between text-[13px] text-slate-400">
                <span>{item.label}</span>
                <item.icon className={`w-4 h-4 ${item.accent}`} />
              </div>
              <div className="text-3xl font-semibold font-mono text-white">{item.value}</div>
              <div className="text-[13px] text-slate-400">{item.sub}</div>
            </div>
          ))}
        </section>

        {/* Main Charts Row */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="studio-card p-6 flex flex-col">
            <h2 className="text-base font-semibold text-white mb-4">Object Class Distribution</h2>
            <div className="w-full h-80">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart
                  data={data.class_distribution}
                  layout="vertical"
                  margin={{ left: 16, right: 24, top: 4, bottom: 4 }}
                >
                  <XAxis type="number" tick={{ fill: '#94a3b8', fontSize: 13 }} />
                  <YAxis
                    dataKey="name"
                    type="category"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: '#e2e8f0', fontSize: 13 }}
                    width={115}
                  />
                  <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
                  <Bar dataKey="count" radius={[0, 6, 6, 0]} barSize={20} isAnimationActive={false}>
                    {data.class_distribution.map((entry, idx) => (
                      <Cell key={idx} fill={getClassColor(entry.id)} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="studio-card p-6 flex flex-col">
            <h2 className="text-base font-semibold text-white mb-4">Annotation Coverage</h2>
            <div className="w-full h-80 relative">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <PieChart>
                  <Pie
                    data={pieData}
                    cx="50%"
                    cy="50%"
                    innerRadius={74}
                    outerRadius={116}
                    paddingAngle={4}
                    dataKey="value"
                    stroke="none"
                    isAnimationActive={false}
                  >
                    <Cell fill="#3b82f6" />
                    <Cell fill="rgba(148,163,184,0.18)" />
                  </Pie>
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-3xl font-semibold font-mono text-white">
                  {progress.toFixed(0)}%
                </span>
                <span className="text-[13px] text-slate-400">
                  {data.labeled_samples} / {data.total_samples}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Behavioral Command Diversity */}
        <section className="studio-card p-6">
          <h2 className="text-base font-semibold text-white flex items-center gap-2 mb-4">
            <Activity className="w-4 h-4 text-emerald-400" />
            Behavioral Command Distribution
          </h2>
          <div className="w-full h-64">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={data.command_distribution} margin={{ top: 8, right: 24, left: 8, bottom: 8 }}>
                <XAxis dataKey="name" tick={{ fill: '#cbd5e1', fontSize: 13 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: '#94a3b8', fontSize: 13 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
                <Bar dataKey="count" radius={[6, 6, 0, 0]} barSize={48} isAnimationActive={false}>
                  {data.command_distribution.map((_e, idx) => (
                    <Cell key={idx} fill={idx === 0 ? '#10b981' : '#3b82f6'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Lane, Polygon & Driving Context Breakdown */}
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5 pb-6">
          <DistributionCard
            title="Lane Types"
            items={data.lane_distribution || []}
            colorOf={(name) => getLaneColor(name)}
          />
          <DistributionCard
            title="Drivable & Region Polygons"
            items={data.polygon_distribution || []}
            colorOf={(_name, i) => getPolygonColor(i)}
          />
          <DistributionCard
            title="Weather Conditions"
            items={data.weather_distribution || []}
            colorOf={() => '#38bdf8'}
          />
          <DistributionCard
            title="Time of Day"
            items={data.time_of_day_distribution || []}
            colorOf={() => '#f59e0b'}
          />
        </section>
      </div>
    </MainLayout>
  );
};

interface DistributionCardProps {
  title: string;
  items: { name: string; count: number }[];
  colorOf: (name: string, idx: number) => string;
}

const DistributionCard: React.FC<DistributionCardProps> = ({ title, items, colorOf }) => {
  const maxVal = Math.max(1, ...items.map((x) => x.count));
  return (
    <div className="studio-card p-5 space-y-3">
      <h3 className="text-sm font-semibold text-white">{title}</h3>
      {items.length === 0 ? (
        <p className="text-[13px] text-slate-500">No entries recorded yet.</p>
      ) : (
        <div className="space-y-2.5">
          {items.map((item, idx) => (
            <div key={item.name} className="space-y-1">
              <div className="flex justify-between text-[13px]">
                <span className="text-slate-300 capitalize truncate">{item.name}</span>
                <span className="font-mono text-slate-200">{item.count}</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${(item.count / maxVal) * 100}%`,
                    backgroundColor: colorOf(item.name, idx),
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
