// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createInitialState } from '../data/fixtures';
import { STORAGE_KEY } from '../lib/demoState';
import { DemoProvider, useDemo } from './DemoStore';
import { ToastProvider } from './ToastProvider';

function Probe() {
  const { state, createProject } = useDemo();
  return (
    <>
      <p data-testid="projects">{state.projects.map((project) => project.name).join('|')}</p>
      <button
        type="button"
        onClick={() =>
          createProject({ name: 'Probe project', schema: 'probe', description: '', template: 'customer' })
        }
      >
        Create
      </button>
    </>
  );
}

function renderStore() {
  return render(
    <ToastProvider>
      <DemoProvider>
        <Probe />
      </DemoProvider>
    </ToastProvider>,
  );
}

beforeEach(() => {
  // jsdom has no matchMedia; the store reads it to resolve the system theme.
  window.matchMedia = () =>
    ({ matches: false, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('DemoProvider persistence', () => {
  it('writes state changes to localStorage', async () => {
    renderStore();
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(window.localStorage.getItem(STORAGE_KEY)).toContain('Probe project'));
  });

  it('flushes a pending save synchronously on pagehide', () => {
    renderStore();
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
    window.dispatchEvent(new Event('pagehide'));
    expect(window.localStorage.getItem(STORAGE_KEY)).toContain('Probe project');
  });

  it('flushes a pending save on unmount', () => {
    const { unmount } = renderStore();
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    unmount();
    expect(window.localStorage.getItem(STORAGE_KEY)).toContain('Probe project');
  });

  it('backs up unreadable saved data before loading fixtures', () => {
    window.localStorage.setItem(STORAGE_KEY, '{not json');
    renderStore();
    const backupKeys = Object.keys(window.localStorage).filter((key) =>
      key.startsWith(`${STORAGE_KEY}:backup-`),
    );
    expect(backupKeys).toHaveLength(1);
    expect(window.localStorage.getItem(backupKeys[0]!)).toBe('{not json');
    expect(screen.getByRole('alert').textContent).toContain(backupKeys[0]);
  });

  it('adopts state written by another tab', () => {
    renderStore();
    const other = createInitialState();
    other.projects[0]!.name = 'Renamed in another tab';
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: STORAGE_KEY, newValue: JSON.stringify(other) }),
      );
    });
    expect(screen.getByTestId('projects').textContent).toContain('Renamed in another tab');
  });
});
