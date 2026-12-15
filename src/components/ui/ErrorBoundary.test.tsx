// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { STORAGE_KEY } from '../../lib/demoState';
import { ErrorBoundary, PageErrorBoundary } from './ErrorBoundary';

function Boom(): never {
  throw new Error('kaboom');
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe('ErrorBoundary', () => {
  it('shows the fallback and resets saved data while keeping a backup', () => {
    // React re-dispatches render errors to window in development; keep the expected one quiet.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const quiet = (event: ErrorEvent) => { event.preventDefault(); };
    window.addEventListener('error', quiet);
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    // A clock change must not prune the only backup of the just-cleared data.
    vi.spyOn(Date, 'now').mockReturnValue(10);
    for (const time of [10, 20, 30, 40]) {
      window.localStorage.setItem(`${STORAGE_KEY}:backup-${time}`, `old-${time}`);
    }
    window.localStorage.setItem(STORAGE_KEY, '{"saved":true}');

    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert').textContent).toContain('kaboom');

    fireEvent.click(screen.getByRole('button', { name: 'Reset local data' }));
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
    const backups = Object.keys(window.localStorage).filter((key) => key.startsWith(`${STORAGE_KEY}:backup-`));
    expect(backups.sort()).toEqual([11, 30, 40].map(time => `${STORAGE_KEY}:backup-${time}`));
    expect(window.localStorage.getItem(`${STORAGE_KEY}:backup-11`)).toBe('{"saved":true}');
    expect(reload).toHaveBeenCalledOnce();
    window.removeEventListener('error', quiet);
  });

  it('keeps saved data and older backups when a new backup cannot be written', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const quiet = (event: ErrorEvent) => { event.preventDefault(); };
    window.addEventListener('error', quiet);
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    for (const time of [1, 2, 3, 4]) {
      window.localStorage.setItem(`${STORAGE_KEY}:backup-${time}`, `old-${time}`);
    }
    window.localStorage.setItem(STORAGE_KEY, '{"saved":true}');
    const realSetItem: unknown = Object.getOwnPropertyDescriptor(Storage.prototype, 'setItem')?.value;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key.startsWith(`${STORAGE_KEY}:backup-`)) throw new DOMException('full', 'QuotaExceededError');
      Reflect.apply(realSetItem as Storage['setItem'], this, [key, value]);
    });

    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Reset local data' }));

    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('{"saved":true}');
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('Could not back up your saved work');
    const backups = Object.keys(window.localStorage)
      .filter((key) => key.startsWith(`${STORAGE_KEY}:backup-`)).sort();
    expect(backups).toEqual([1, 2, 3, 4].map(time => `${STORAGE_KEY}:backup-${time}`));
    window.removeEventListener('error', quiet);
  });

  it('does not reload when the backed-up data cannot be cleared', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const quiet = (event: ErrorEvent) => { event.preventDefault(); };
    window.addEventListener('error', quiet);
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    window.localStorage.setItem(STORAGE_KEY, '{"saved":true}');
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });

    render(<ErrorBoundary><Boom /></ErrorBoundary>);
    fireEvent.click(screen.getByRole('button', { name: 'Reset local data' }));
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('{"saved":true}');
    const backups = Object.keys(window.localStorage).filter((key) => key.startsWith(`${STORAGE_KEY}:backup-`));
    expect(backups.map((key) => window.localStorage.getItem(key))).toEqual(['{"saved":true}']);
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('Could not clear your saved work');
    window.removeEventListener('error', quiet);
  });

  it('shows a page-level message without touching saved data', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const quiet = (event: ErrorEvent) => { event.preventDefault(); };
    window.addEventListener('error', quiet);
    window.localStorage.setItem(STORAGE_KEY, '{"saved":true}');
    render(
      <PageErrorBoundary>
        <Boom />
      </PageErrorBoundary>,
    );
    expect(screen.getByRole('alert').textContent).toContain('Your saved work is untouched');
    expect(screen.queryByRole('button', { name: 'Reset local data' })).toBeNull();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('{"saved":true}');
    window.removeEventListener('error', quiet);
  });
});
