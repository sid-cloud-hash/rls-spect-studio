import { describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { AppRoutes } from './App';
import WorkspaceRoutes from './pages/WorkspaceRoutes';
import { createInitialState } from './data/fixtures';
import * as demoState from './lib/demoState';
import { ingestEvidence } from './lib/evidence/engine';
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
      const markup = renderRoute(path);
      expect(markup.length).toBeGreaterThan(500);
      expect(markup).toContain(expected);
    });
  }

  it('sends landing visitors to the import flow and shows no invented prices', () => {
    const landing = renderRoute('/');
    expect(landing.includes('href="/app/import"')).toBe(true);
    expect(landing.includes('Check your migrations')).toBe(true);
    expect(landing.includes('sample-report/notely-client-report.html')).toBe(true);
    expect(landing.includes('issues/new?template=review_request.yml')).toBe(true);
    expect(landing.includes('mailto:')).toBe(false);
    expect(/\$\d+/.test(landing)).toBe(false);
    expect(landing.includes('v0.1')).toBe(false);
  });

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
      const markup = renderRoute('/app/matrix?project=proj-commerce&suite=suite-desk');

      expect(markup).toContain('No checks in this scope yet');
      expect(markup).toContain('Add an expected access check');
      expect(markup.match(/href="\/app\/scenarios\/new\?suite=suite-desk"/g)).toHaveLength(2);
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
      const markup = renderRoute(`/app/matrix?project=${projectId}`);
      const links = markup.match(/<a\b[^>]*>.*?<\/a>/g) ?? [];

      expect(markup).toContain('No checks in this scope yet');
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

  it('never substitutes another report for an explicit unavailable evidence link', async () => {
    const state = createInitialState();
    const first = {
      ...(await ingestEvidence({
        fileName: 'first-synthetic.tap',
        pack: null,
        project: null,
        suite: null,
        scenarios: [],
        text: 'TAP version 13\n1..1\nok 1 - First synthetic check',
      })),
      id: 'EVD-first',
    };
    const selected = { ...first, id: 'EVD-selected' };
    const invalid = { ...first, id: 'EVD-invalid', status: 'invalid' as const };
    const load = vi.spyOn(demoState, 'loadPersistedState').mockReturnValue({
      state: { ...state, evidence: [first, selected, invalid] },
      recovery: null,
    });

    try {
      for (const id of ['EVD-invalid', 'EVD-missing', '']) {
        const markup = renderRoute(`/app/reports?type=verified&evidence=${id}`);
        expect(markup).toContain('Requested evidence is unavailable');
        expect(markup).not.toContain('Download HTML');
        expect(markup).not.toContain('Print / Save PDF');
        expect(markup).not.toContain('EVD-first');
      }

      const generic = renderRoute('/app/reports?type=verified');
      expect(generic).toContain('Download HTML');
      expect(generic).toContain('value="EVD-first" selected=""');
      const explicit = renderRoute('/app/reports?type=verified&evidence=EVD-selected');
      expect(explicit).toContain('Download HTML');
      expect(explicit).toContain('value="EVD-selected" selected=""');

      expect(renderRoute('/app/evidence/EVD-invalid')).not.toContain('Open verified report');
      expect(renderRoute('/app/evidence/EVD-selected')).toContain('Open verified report');
    } finally {
      load.mockRestore();
    }
  });

  it('waits for the requested running demo instead of exporting another run', () => {
    const state = createInitialState();
    const fixture = state.runs.at(0);
    if (!fixture) throw new Error('Missing completed run fixture');
    const running = { ...fixture, id: 'RUN-pending', status: 'running' as const };
    const load = vi.spyOn(demoState, 'loadPersistedState').mockReturnValue({
      state: { ...state, runs: [running, fixture] },
      recovery: null,
    });

    try {
      const markup = renderRoute('/app/reports?run=RUN-pending');
      expect(markup).toContain('is still simulating');
      expect(markup).toContain('href="/app/runs/RUN-pending"');
      expect(markup).not.toContain('id="report-paper"');
      expect(markup).not.toContain('Download HTML');
      expect(markup).not.toContain('Print / Save PDF');
      expect(markup).not.toContain('Copy summary');
      expect(markup).not.toContain(fixture.id);
    } finally {
      load.mockRestore();
    }
  });

  it('keeps the demo boundary visible in the exported report view', () => {
    const markup = renderRoute('/app/reports');
    expect(markup).toContain('DEMO');
    expect(markup).toContain('No report is uploaded anywhere');
  });

  it('keeps verified reporting separate and integrity-scoped by default', () => {
    const markup = renderRoute('/app/reports?type=verified');
    expect(markup).toContain('Verified execution report');
    expect(markup).toContain('hashes prove file integrity only');
    expect(markup).toContain('No reportable execution evidence');
  });
});
