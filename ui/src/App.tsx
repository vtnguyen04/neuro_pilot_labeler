import React, { Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';

const ProjectsPage = React.lazy(() =>
  import('./pages/ProjectsPage').then((m) => ({ default: m.ProjectsPage }))
);
const DatasetPage = React.lazy(() =>
  import('./pages/DatasetPage').then((m) => ({ default: m.DatasetPage }))
);
const AnnotatePage = React.lazy(() =>
  import('./pages/AnnotatePage').then((m) => ({ default: m.AnnotatePage }))
);
const VersionsPage = React.lazy(() =>
  import('./pages/VersionsPage').then((m) => ({ default: m.VersionsPage }))
);
const AnalyticsPage = React.lazy(() =>
  import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage }))
);

const PageLoader: React.FC = () => (
  <div className="h-screen w-screen flex flex-col items-center justify-center gap-3 bg-[#0b0d12]">
    <div className="w-10 h-10 border-4 border-white/10 border-t-blue-500 rounded-full animate-spin" />
    <span className="text-sm text-slate-400">Loading workspace...</span>
  </div>
);

function App() {
  return (
    <BrowserRouter>
      <div className="h-screen w-screen overflow-hidden bg-[#0b0d12] text-slate-100 selection:bg-blue-500/30 selection:text-white">
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/" element={<ProjectsPage />} />
            <Route path="/dataset/:id" element={<DatasetPage />} />
            <Route path="/annotate/:id" element={<AnnotatePage />} />
            <Route path="/versions/:id" element={<VersionsPage />} />
            <Route path="/analytics/:id" element={<AnalyticsPage />} />
          </Routes>
        </Suspense>
      </div>
    </BrowserRouter>
  );
}

export default App;
