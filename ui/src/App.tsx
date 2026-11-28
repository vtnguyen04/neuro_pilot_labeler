import React, { Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from './components/ui/Toast';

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
const DataEnginePage = React.lazy(() =>
  import('./pages/DataEnginePage').then((m) => ({ default: m.DataEnginePage }))
);

const PageLoader: React.FC = () => (
  <div className="h-screen w-screen flex flex-col items-center justify-center gap-3 bg-[#0a0b0d]">
    <div className="w-8 h-8 border-2 border-white/10 border-t-blue-500 rounded-full animate-spin" />
    <span className="text-[13px] text-zinc-400">Loading workspace...</span>
  </div>
);

function App() {
  return (
    <ToastProvider>
      <BrowserRouter>
        <div className="h-screen w-screen overflow-hidden bg-[#0a0b0d] text-zinc-100 selection:bg-blue-500/30 selection:text-white">
          <Suspense fallback={<PageLoader />}>
            <Routes>
              <Route path="/" element={<ProjectsPage />} />
              <Route path="/dataset/:id" element={<DatasetPage />} />
              <Route path="/annotate/:id" element={<AnnotatePage />} />
              <Route path="/versions/:id" element={<VersionsPage />} />
              <Route path="/analytics/:id" element={<AnalyticsPage />} />
              <Route path="/flywheel/:id" element={<DataEnginePage />} />
            </Routes>
          </Suspense>
        </div>
      </BrowserRouter>
    </ToastProvider>
  );
}

export default App;
