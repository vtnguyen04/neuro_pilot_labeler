import {
  Activity,
  AlertCircle,
  ArrowLeft,
  Box,
  GitBranch,
  Hexagon,
  Route,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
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
  backgroundColor: '#14161a',
  border: '1px solid rgba(255,255,255,0.14)',
  borderRadius: '8px',
  fontSize: '13px',
  color: '#f3f4f6',
};

export const AnalyticsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const projectId = id ? parseInt(id, 10) : NaN;
  const navigate = useNavigate();

  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadAnalytics = useCallback(() => {
    if (!Number.isFinite(projectId)) {
      setErrorMsg('Invalid project ID.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    const ac = new AbortController();
    API.labels
      .getAnalytics(projectId, ac.signal)
      .then(setData)
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load analytics');
      })
      .finally(() => {
        if (!ac.signal.aborted) setLoading(false);
      });
    return () => ac.abort();
  }, [projectId]);

  useEffect(() => {
    const cancel = loadAnalytics();
    return () => {
      if (cancel) cancel();
    };
  }, [loadAnalytics]);

  if (loading) {
    return (
      <MainLayout>
        <div className="h-full flex items-center justify-center text-[13px] text-zinc-400">
          Computing dataset statistics...
        </div>
      </MainLayout>
    );
  }

  if (errorMsg || !data) {
    return (
      <MainLayout>
        <div className="h-full flex flex-col items-center justify-center gap-4 p-6 text-center">
          <AlertCircle className="w-8 h-8 text-rose-400" />
          <div>
            <p className="text-[15px] font-semibold text-zinc-100">Analytics unavailable</p>
            <p className="text-[13px] text-zinc-400 mt-1">{errorMsg || 'No data returned.'}</p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => navigate(`/dataset/${projectId}`)}
              className="btn-secondary"
            >
              <ArrowLeft className="w-4 h-4" />
              Dataset
            </button>
            <button type="button" onClick={loadAnalytics} className="btn-primary">
              Retry
            </button>
          </div>
        </div>
      </MainLayout>
    );
  }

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
      sub: `Across ${(data.samples_with_lanes ?? 0).toLocaleString()} frames`,
      icon: GitBranch,
      accent: 'text-sky-400',
    },
    {
      label: 'Drivable Polygons',
      value: (data.total_polygons ?? 0).toLocaleString(),
      sub: `Across ${(data.samples_with_polygons ?? 0).toLocaleString()} frames`,
      icon: Hexagon,
      accent: 'text-cyan-400',
    },
    {
      label: 'Ego Waypoints',
      value: data.total_waypoints.toLocaleString(),
      sub: `Across ${data.samples_with_waypoints.toLocaleString()} frames`,
      icon: Route,
      accent: 'text-emerald-400',
    },
  ];

  return (
    <MainLayout>
      <div className="p-6 space-y-5 max-w-[1500px] mx-auto">
        <header className="flex flex-wrap justify-between items-center gap-4 pb-4 border-b border-white/[0.08]">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigate(`/dataset/${projectId}`)}
              className="btn-secondary p-2"
              aria-label="Back to dataset"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h1 className="text-[22px] font-semibold text-zinc-100 tracking-tight">
                Dataset Analytics
              </h1>
              <p className="text-[13px] text-zinc-400 mt-0.5">
                Distribution across object classes, lane topology, regions, commands, and scene
                context.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-5 text-right">
            <div>
              <div className="text-[13px] text-zinc-400">Coverage</div>
              <div className="text-lg font-semibold font-mono num text-emerald-400">
                {progress.toFixed(1)}%
              </div>
            </div>
            <div className="w-px h-8 bg-white/[0.08]" />
            <div>
              <div className="text-[13px] text-zinc-400">Total Frames</div>
              <div className="text-lg font-semibold font-mono num text-zinc-100">
                {data.total_samples.toLocaleString()}
              </div>
            </div>
          </div>
        </header>

        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {kpis.map((item) => (
            <div key={item.label} className="studio-card p-4 space-y-1.5">
              <div className="flex items-center justify-between text-[13px] text-zinc-400">
                <span>{item.label}</span>
                <item.icon className={`w-4 h-4 ${item.accent}`} />
              </div>
              <div className="text-[26px] font-semibold font-mono num text-zinc-100 leading-tight">
                {item.value}
              </div>
              <div className="text-[13px] text-zinc-400">{item.sub}</div>
            </div>
          ))}
        </section>

        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="studio-card p-5 flex flex-col">
            <h2 className="text-[15px] font-semibold text-zinc-100 mb-3">
              Object Class Distribution
            </h2>
            {data.class_distribution.length === 0 ? (
              <div className="h-72 flex items-center justify-center text-[13px] text-zinc-500">
                No bounding box annotations recorded yet.
              </div>
            ) : (
              <div className="w-full h-72">
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <BarChart
                    data={data.class_distribution}
                    layout="vertical"
                    margin={{ left: 12, right: 20, top: 4, bottom: 4 }}
                  >
                    <CartesianGrid
                      horizontal={false}
                      stroke="rgba(255,255,255,0.06)"
                      strokeDasharray="3 3"
                    />
                    <XAxis
                      type="number"
                      tick={{ fill: '#a1a1aa', fontSize: 13 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      dataKey="name"
                      type="category"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: '#e4e4e7', fontSize: 13 }}
                      width={118}
                    />
                    <Tooltip
                      contentStyle={TOOLTIP_STYLE}
                      cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                    />
                    <Bar dataKey="count" radius={[0, 5, 5, 0]} barSize={18} isAnimationActive={false}>
                      {data.class_distribution.map((entry, idx) => (
                        <Cell key={idx} fill={getClassColor(entry.id)} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="studio-card p-5 flex flex-col">
            <h2 className="text-[15px] font-semibold text-zinc-100 mb-3">Annotation Coverage</h2>
            <div className="w-full h-72 relative">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <PieChart>
                  <Pie
                    data={pieData}
                    cx="50%"
                    cy="50%"
                    innerRadius={70}
                    outerRadius={106}
                    paddingAngle={3}
                    dataKey="value"
                    stroke="none"
                    isAnimationActive={false}
                  >
                    <Cell fill="#3b82f6" />
                    <Cell fill="rgba(161,161,170,0.16)" />
                  </Pie>
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-[26px] font-semibold font-mono num text-zinc-100">
                  {progress.toFixed(0)}%
                </span>
                <span className="text-[13px] font-mono num text-zinc-400">
                  {data.labeled_samples.toLocaleString()} / {data.total_samples.toLocaleString()}
                </span>
              </div>
            </div>
          </div>
        </section>

        <section className="studio-card p-5">
          <h2 className="text-[15px] font-semibold text-zinc-100 flex items-center gap-2 mb-3">
            <Activity className="w-4 h-4 text-emerald-400" />
            Behavioral Command Distribution
          </h2>
          {data.command_distribution.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-[13px] text-zinc-500">
              No labeled command records yet.
            </div>
          ) : (
            <div className="w-full h-60">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart
                  data={data.command_distribution}
                  margin={{ top: 8, right: 20, left: 4, bottom: 8 }}
                >
                  <CartesianGrid
                    vertical={false}
                    stroke="rgba(255,255,255,0.06)"
                    strokeDasharray="3 3"
                  />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: '#d4d4d8', fontSize: 13 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: '#a1a1aa', fontSize: 13 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                  />
                  <Bar dataKey="count" radius={[5, 5, 0, 0]} barSize={44} isAnimationActive={false}>
                    {data.command_distribution.map((entry, idx) => (
                      <Cell key={idx} fill={entry.id === 0 ? '#10b981' : '#3b82f6'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 pb-6">
          <DistributionCard
            title="Lane Types"
            items={data.lane_distribution || []}
            colorOf={(name) => getLaneColor(name)}
          />
          <DistributionCard
            title="Polygon Regions"
            items={data.polygon_distribution || []}
            colorOf={(_name, i) => getPolygonColor(i)}
          />
          <DistributionCard
            title="Weather"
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
  const total = items.reduce((acc, x) => acc + x.count, 0);
  const maxVal = Math.max(1, ...items.map((x) => x.count));
  return (
    <div className="studio-card p-4 space-y-3">
      <h3 className="text-[14px] font-semibold text-zinc-100">{title}</h3>
      {items.length === 0 ? (
        <p className="text-[13px] text-zinc-500">No entries recorded yet.</p>
      ) : (
        <div className="space-y-2.5">
          {items.map((item, idx) => {
            const share = total > 0 ? Math.round((item.count / total) * 100) : 0;
            return (
              <div key={item.name} className="space-y-1">
                <div className="flex justify-between gap-2 text-[13px]">
                  <span className="text-zinc-300 capitalize truncate">{item.name}</span>
                  <span className="font-mono num text-zinc-200 shrink-0">
                    {item.count.toLocaleString()}{' '}
                    <span className="text-zinc-500">({share}%)</span>
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${(item.count / maxVal) * 100}%`,
                      backgroundColor: colorOf(item.name, idx),
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
