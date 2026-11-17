import { useEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AppLayout } from './components/workspace/AppLayout';
import { Docs } from './pages/Docs';
import { EvidenceDetail, EvidenceImport } from './pages/Evidence';
import { ImportMigrations } from './pages/ImportMigrations';
import Landing from './pages/Landing';
import { Matrix } from './pages/Matrix';
import { NotFound } from './pages/NotFound';
import Overview from './pages/Overview';
import { PolicyImports, PolicyInventory } from './pages/PolicyInventory';
import { ProjectDetail } from './pages/ProjectDetail';
import { Projects } from './pages/Projects';
import { Reports } from './pages/Reports';
import { RunDetail } from './pages/RunDetail';
import { Runs } from './pages/Runs';
import { ScenarioBuilder } from './pages/ScenarioBuilder';
import { Settings } from './pages/Settings';
import { SuiteDetail } from './pages/SuiteDetail';
import { Suites } from './pages/Suites';
import { TestPack } from './pages/TestPack';
import { DemoProvider } from './state/DemoStore';
import { ToastProvider } from './state/ToastProvider';

function ScrollToTop() {
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [pathname]);

  return null;
}

export function AppRoutes() {
  return (
    <>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/app" element={<AppLayout />}>
          <Route index element={<Overview />} />
          <Route path="projects" element={<Projects />} />
          <Route path="projects/:projectId" element={<ProjectDetail />} />
          <Route path="import" element={<ImportMigrations />} />
          <Route path="inventory" element={<PolicyImports />} />
          <Route path="inventory/:projectId" element={<PolicyInventory />} />
          <Route path="suites" element={<Suites />} />
          <Route path="suites/:suiteId" element={<SuiteDetail />} />
          <Route path="matrix" element={<Matrix />} />
          <Route path="scenarios/new" element={<ScenarioBuilder />} />
          <Route path="runs" element={<Runs />} />
          <Route path="runs/:runId" element={<RunDetail />} />
          <Route path="test-pack" element={<TestPack />} />
          <Route path="evidence" element={<EvidenceImport />} />
          <Route path="evidence/:evidenceId" element={<EvidenceDetail />} />
          <Route path="reports" element={<Reports />} />
          <Route path="docs" element={<Docs />} />
          <Route path="settings" element={<Settings />} />
          <Route path="*" element={<NotFound />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <DemoProvider>
          <AppRoutes />
        </DemoProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
