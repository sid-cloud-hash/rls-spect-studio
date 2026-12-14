// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createInitialState } from '../data/fixtures';
import { STORAGE_KEY } from '../lib/demoState';
import { DemoProvider, useDemo } from './DemoStore';
import { ToastProvider } from './ToastProvider';

function Probe() {
  const { state, createProject, setPersistence } = useDemo();
  return (
    <>
      <p data-testid="persistence">{state.settings.persistence ? 'on' : 'off'}</p>
      <button type="button" onClick={() => { setPersistence(false); }}>Stop remembering</button>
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
    ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }) as unknown as MediaQueryList;
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('DemoProvider persistence', () => {
  it('writes state changes to localStorage', async () => {
    renderStore();
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => { expect(window.localStorage.getItem(STORAGE_KEY)).toContain('Probe project'); });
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
    expect(window.localStorage.getItem(backupKeys[0])).toBe('{not json');
    expect(screen.getByRole('alert').textContent).toContain(backupKeys[0]);
  });

  it('keeps session work and avoids writes when another tab saves after this tab opts out', () => {
    renderStore();
    fireEvent.click(screen.getByRole('button', { name: 'Stop remembering' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    const other = createInitialState();
    other.projects[0].name = 'Other tab project';
    const foreign = JSON.stringify(other);

    for (const value of [foreign, '{not json']) {
      window.localStorage.setItem(STORAGE_KEY, value);
      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: value }));
        window.dispatchEvent(new Event('pagehide'));
      });
      expect(screen.getByTestId('persistence').textContent).toContain('off');
      expect(screen.getByTestId('projects').textContent).toContain('Probe project');
      expect(screen.getByTestId('projects').textContent).not.toContain('Other tab project');
      expect(Object.keys(window.localStorage)).toEqual([STORAGE_KEY]);
      expect(window.localStorage.getItem(STORAGE_KEY)).toBe(value);
    }
  });

  it('does not flush a stale pending write after accepting a readable snapshot', () => {
    renderStore();
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    const other = createInitialState();
    other.projects[0].name = 'New snapshot';
    const foreign = JSON.stringify(other);
    window.localStorage.setItem(STORAGE_KEY, foreign);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: foreign }));
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(screen.getByTestId('projects').textContent).toContain('New snapshot');
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(foreign);
  });

  it('adopts state written by another tab', () => {
    renderStore();
    const other = createInitialState();
    other.projects[0].name = 'Renamed in another tab';
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: STORAGE_KEY, newValue: JSON.stringify(other) }),
      );
    });
    expect(screen.getByTestId('projects').textContent).toContain('Renamed in another tab');
  });

  it.each([
    ['a newer schema version', JSON.stringify({ ...createInitialState(), schemaVersion: 999 })],
    ['corrupt JSON', '{not json'],
  ])('backs up %s written by another tab and stops saving over it', (_label, foreign) => {
    renderStore();
    fireEvent.click(screen.getByRole('button', { name: 'Create' })); // a save is now pending
    window.localStorage.setItem(STORAGE_KEY, foreign);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: foreign }));
    });
    const backupKeys = Object.keys(window.localStorage).filter((key) =>
      key.startsWith(`${STORAGE_KEY}:backup-`),
    );
    expect(backupKeys).toHaveLength(1);
    expect(window.localStorage.getItem(backupKeys[0])).toBe(foreign);
    expect(screen.getByRole('alert').textContent).toContain(backupKeys[0]);

    window.dispatchEvent(new Event('pagehide'));
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    window.dispatchEvent(new Event('pagehide'));
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(foreign);
  });

  it('resumes saving once another tab writes readable state again', () => {
    renderStore();
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: '{not json' }));
    });
    const readable = JSON.stringify(createInitialState());
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: readable }));
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    window.dispatchEvent(new Event('pagehide'));
    expect(window.localStorage.getItem(STORAGE_KEY)).toContain('Probe project');
  });

  it('ignores a key removal from another tab without blocking saves', () => {
    renderStore();
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: null }));
    });
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    window.dispatchEvent(new Event('pagehide'));
    expect(window.localStorage.getItem(STORAGE_KEY)).toContain('Probe project');
  });
});
