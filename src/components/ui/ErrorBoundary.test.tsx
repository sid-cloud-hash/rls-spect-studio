// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { STORAGE_KEY } from '../../lib/demoState';
import { ErrorBoundary } from './ErrorBoundary';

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
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const quiet = (event: ErrorEvent) => event.preventDefault();
    window.addEventListener('error', quiet);
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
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
    expect(backups.map((key) => window.localStorage.getItem(key))).toEqual(['{"saved":true}']);
    expect(reload).toHaveBeenCalledOnce();
    window.removeEventListener('error', quiet);
  });
});
