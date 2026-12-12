import { describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { AppRoutes } from './App';
import WorkspaceRoutes from './pages/WorkspaceRoutes';
import { createInitialState } from './data/fixtures';
import * as demoState from './lib/demoState';
import { DemoProvider } from './state/DemoStore';
import { ToastProvider } from './state/ToastProvider';

function renderRoute(path: string): string {
  return renderToString(
    // StaticRouter marks the context static, so the router skips useLayoutEffect under renderToString.
    <StaticRouter location={path}>
      <ToastProvider>
        <DemoProvider>
          <AppRoutes workspace={<WorkspaceRoutes />} />
        </DemoProvider>
      </ToastProvider>
    </StaticRouter>,
  );
}

describe('route smoke rendering', () => {
  const routes: Array<[string, string]> = [
    ['/', 'RLSpect'],
    ['/app', 'Test agreement'],
    ['/app/projects', 'Schemas, held'],
    ['/app/projects/proj-commerce', 'Customer isolation'],
    ['/app/suites', 'Group the boundaries'],
    ['/app/suites/suite-orbit', 'Access matrix'],
    ['/app/matrix', 'Access matrix'],
    ['/app/scenarios/new', 'Write down what'],
    ['/app/runs', 'Every observation'],
    ['/app/runs/RUN-0041', 'RUN-0041'],
    ['/app/reports', 'Turn demo evidence'],
    ['/app/import', 'Import'],
    ['/app/test-pack', 'pgTAP'],
    ['/app/evidence', 'Import what'],
    ['/app/evidence/EVD-missing', 'execution record'],
    ['/app/reports?type=verified', 'Verified execution report'],
    ['/app/docs', 'Read the workbench'],
    ['/app/settings', 'Make the workbench'],
    ['/app/does-not-exist', 'Route not found'],
  ];

  for (const [path, expected] of routes) {
    it(`renders ${path}`, () => {
      const html = renderRoute(path);
      expect(html.length).toBeGreaterThan(500);
      expect(html).toContain(expected);
    });
  }

  it('links matrix actions to the selected suite, with a first-suite fallback for all suites', () => {
    const scoped = renderRoute('/app/matrix?project=proj-commerce&suite=suite-desk');
    expect(scoped).toContain('href="/app/suites/suite-desk"');
    expect(scoped).toContain('href="/app/scenarios/new?suite=suite-desk"');

    const all = renderRoute('/app/matrix?project=proj-commerce');
    expect(all).toContain('href="/app/suites/suite-orbit"');
    expect(all).toContain('href="/app/scenarios/new?suite=suite-orbit"');
  });

  it('uses the empty selected suite for both links that add a matrix check', () => {
    const state = createInitialState();
    const load = vi.spyOn(demoState, 'loadPersistedState').mockReturnValue({
      state: {
        ...state,
        scenarios: state.scenarios.filter((scenario) => scenario.suiteId !== 'suite-desk'),
      },
      recovery: null,
    });

    try {
      const html = renderRoute('/app/matrix?project=proj-commerce&suite=suite-desk');

      expect(html).toContain('No checks in this scope yet');
      expect(html).toContain('Add an expected access check');
      expect(html.match(/href="\/app\/scenarios\/new\?suite=suite-desk"/g)).toHaveLength(2);
    } finally {
      load.mockRestore();
    }
  });

  it('keeps the selected project in matrix actions when it has no suites', () => {
    const state = createInitialState();
    const projectId = 'proj-commerce';
    const load = vi.spyOn(demoState, 'loadPersistedState').mockReturnValue({
      state: {
        ...state,
        activeProjectId: 'proj-atlas',
        suites: state.suites.filter((suite) => suite.projectId !== projectId),
        scenarios: state.scenarios.filter((scenario) => scenario.projectId !== projectId),
      },
      recovery: null,
    });

    try {
      const html = renderRoute(`/app/matrix?project=${projectId}`);
      const links = html.match(/<a\b[^>]*>.*?<\/a>/g) ?? [];

      expect(html).toContain('No checks in this scope yet');
      expect(links.find((link) => link.includes('Suite detail'))).toContain(
        `href="/app/suites?project=${projectId}"`,
      );
      expect(links.find((link) => link.includes('New scenario'))).toContain(
        `href="/app/scenarios/new?project=${projectId}"`,
      );
      expect(links.find((link) => link.includes('Add an expected access check'))).toContain(
        `href="/app/scenarios/new?project=${projectId}"`,
      );
    } finally {
      load.mockRestore();
    }
  });

  it('keeps the demo boundary visible in the exported report view', () => {
    const html = renderRoute('/app/reports');
    expect(html).toContain('DEMO');
    expect(html).toContain('No report is uploaded anywhere');
  });

  it('keeps verified reporting separate and integrity-scoped by default', () => {
    const html = renderRoute('/app/reports?type=verified');
    expect(html).toContain('Verified execution report');
    expect(html).toContain('hashes prove file integrity only');
    expect(html).toContain('No reportable execution evidence');
  });
});
