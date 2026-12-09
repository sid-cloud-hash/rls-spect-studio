import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { AppRoutes } from './App';
import WorkspaceRoutes from './pages/WorkspaceRoutes';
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
