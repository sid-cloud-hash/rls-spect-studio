import { Route, Routes } from 'react-router-dom';
import { AppLayout } from '../components/workspace/AppLayout';
import { Docs } from './Docs';
import { EvidenceDetail, EvidenceImport } from './Evidence';
import { ImportMigrations } from './ImportMigrations';
import { Matrix } from './Matrix';
import { NotFound } from './NotFound';
import Overview from './Overview';
import { PolicyImports, PolicyInventory } from './PolicyInventory';
import { ProjectDetail } from './ProjectDetail';
import { Projects } from './Projects';
import { Reports } from './Reports';
import { RunDetail } from './RunDetail';
import { Runs } from './Runs';
import { ScenarioBuilder } from './ScenarioBuilder';
import { Settings } from './Settings';
import { SuiteDetail } from './SuiteDetail';
import { Suites } from './Suites';
import { TestPack } from './TestPack';

/** Every /app route. Loaded lazily so the landing page does not download the workspace. */
export default function WorkspaceRoutes() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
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
    </Routes>
  );
}
