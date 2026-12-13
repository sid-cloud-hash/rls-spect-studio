// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import { createInitialState } from '../data/fixtures';
import { STORAGE_KEY } from '../lib/demoState';
import { EVIDENCE_LIMITS, executionStatusLabels } from '../lib/evidence/engine';
import { SQL_IMPORT_LIMITS } from '../lib/sqlImport';
import { DemoProvider } from '../state/DemoStore';
import { ToastProvider } from '../state/ToastProvider';
import WorkspaceRoutes from './WorkspaceRoutes';

function renderApp(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ToastProvider>
        <DemoProvider>
          <AppRoutes workspace={<WorkspaceRoutes />} />
        </DemoProvider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

const saved = () => window.localStorage.getItem(STORAGE_KEY) ?? '';
const pick = (input: HTMLElement, ...files: File[]) => fireEvent.change(input, { target: { files } });

async function importExample() {
  fireEvent.click(screen.getByRole('button', { name: 'Use example files' }));
  await screen.findByRole('heading', { name: 'What the supplied files declare' });
  fireEvent.click(screen.getByRole('button', { name: 'Save static inventory' }));
  await screen.findByRole('heading', { name: 'orders' });
}

beforeEach(() => {
  // jsdom has no matchMedia or scrollTo; the store and ScrollToTop call them.
  window.matchMedia = () =>
    ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }) as unknown as MediaQueryList;
  window.scrollTo = () => undefined;
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('ImportMigrations', () => {
  it('rejects non-.sql and oversized files with a visible error', () => {
    renderApp('/app/import');
    pick(
      screen.getByLabelText(/Choose one or more \.sql files/),
      new File(['select 1;'], 'notes.txt'),
      new File(['x'.repeat(SQL_IMPORT_LIMITS.maxFileBytes + 1)], 'huge.sql'),
    );
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('“notes.txt” is not a .sql file');
    expect(alert.textContent).toContain('“huge.sql” is');
    expect(screen.getByRole('button', { name: 'Analyse files' })).toHaveProperty('disabled', true);
  });

  it('turns the example files into a saved inventory', async () => {
    renderApp('/app/import');
    await importExample();
    await waitFor(() => { expect(saved()).toContain('"importedInventory"'); });
  });
});

describe('Evidence import', () => {
  async function openEvidence() {
    renderApp('/app/import');
    await importExample();
    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Workbench' })).getByRole('link', {
        name: /Execution evidence/,
      }),
    );
    return screen.findByLabelText(/Drop a TAP, pg_prove log or evidence JSON/);
  }

  it('rejects a file over the evidence size limit without reading it', async () => {
    pick(await openEvidence(), new File(['x'.repeat(EVIDENCE_LIMITS.maxBytes + 1)], 'run.tap'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Import rejected');
    expect(alert.textContent).toContain('Nothing was read');
  });

  it('never classifies malformed TAP as passed', async () => {
    // Plan promises three assertions, one is reported, then garbage.
    pick(await openEvidence(), new File(['1..3\nok 1 - looks fine\nbanana\n'], 'broken.tap'));
    await waitFor(() => { expect(saved()).toContain('broken.tap'); });
    type Status = keyof typeof executionStatusLabels;
    const status = (JSON.parse(saved()) as { evidence: Array<{ status: Status }> }).evidence[0].status;
    expect(['incomplete', 'invalid']).toContain(status);
    expect((await screen.findAllByText(executionStatusLabels[status])).length).toBeGreaterThan(0);
    expect(screen.queryByText(executionStatusLabels.passed)).toBeNull();
  });
});

describe('ScenarioBuilder', () => {
  it('requires a rationale of at least 12 characters', () => {
    renderApp('/app/scenarios/new');
    fireEvent.change(screen.getByLabelText('Rationale'), { target: { value: 'too short' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Save expected access' })[0]);
    expect(screen.getByText('Explain the intended access in at least 12 characters.')).toBeTruthy();
    expect(screen.getByLabelText('Rationale').getAttribute('aria-invalid')).toBe('true');
  });

  it('adds a new expected-access check to the store', async () => {
    renderApp('/app/scenarios/new');
    fireEvent.click(screen.getByRole('radio', { name: /^DELETE/ }));
    fireEvent.change(screen.getByLabelText('Rationale'), {
      target: { value: 'Interaction probe: deletes stay owner-scoped.' },
    });
    fireEvent.click(screen.getAllByRole('button', { name: 'Save expected access' })[0]);
    await waitFor(() => { expect(saved()).toContain('Interaction probe: deletes stay owner-scoped.'); });
  });
});

describe('Settings', () => {
  it('removes the saved copy when persistence is turned off', async () => {
    renderApp('/app/settings');
    await waitFor(() => { expect(saved()).toContain('"persistence":true'); });
    fireEvent.click(screen.getByRole('checkbox', { name: /Remember demo changes/ }));
    await waitFor(() => { expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull(); });
  });

  it('reset restores the seeded fixtures', async () => {
    const edited = createInitialState();
    edited.projects[0].name = 'Renamed before reset';
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(edited));
    renderApp('/app/settings');
    fireEvent.click(screen.getByRole('button', { name: 'Reset demo data' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reset demo data' }));
    await waitFor(() => { expect(saved()).toContain(createInitialState().projects[0].name); });
    expect(saved()).not.toContain('Renamed before reset');
  });
});
