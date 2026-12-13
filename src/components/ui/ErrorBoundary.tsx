import { Component, type ErrorInfo, type ReactNode } from 'react';
import { MAX_BACKUPS, STORAGE_KEY, pruneBackups } from '../../lib/demoState';
import { Button } from './Button';

function reloadPage(): void {
  window.location.reload();
}

/** Root boundary: a render error shows a readable message instead of a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }

  resetLocalData = () => {
    try {
      const storage = window.localStorage;
      const raw = storage.getItem(STORAGE_KEY);
      // Make room first, so the new backup is the one that survives.
      pruneBackups(storage, MAX_BACKUPS - 1);
      try {
        // Keep a copy so a reset never destroys the only version of the data.
        if (raw) storage.setItem(`${STORAGE_KEY}:backup-${Date.now()}`, raw);
      } catch {
        /* storage full — the reset still has to happen, or the error comes straight back */
      }
      storage.removeItem(STORAGE_KEY);
    } catch {
      /* storage unavailable — reloading is still the best next step */
    }
    window.location.reload();
  };

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="not-found" role="alert">
        <div className="not-found__card">
          <p className="eyebrow eyebrow--accent">Something went wrong</p>
          <h1>This view could not be displayed.</h1>
          <p>
            The workbench hit an unexpected error. Reloading often helps. If it keeps happening,
            saved local data may be damaged: resetting keeps a backup copy in this browser's local
            storage when there is room for one, and reloads the demo fixtures.
          </p>
          <pre className="mono small">{error.message || String(error)}</pre>
          <div className="not-found__actions">
            <Button onClick={reloadPage}>
              Reload
            </Button>
            <Button variant="danger" onClick={this.resetLocalData}>
              Reset local data
            </Button>
          </div>
        </div>
      </div>
    );
  }
}

/**
 * Page-level boundary inside the workspace: a broken page keeps the sidebar, so the user can
 * move to another page. Key it on the path so navigating away clears the error.
 */
export class PageErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <section className="card" role="alert">
        <p className="eyebrow eyebrow--accent">This page hit an error</p>
        <h1>Something on this page could not be shown.</h1>
        <p>
          Your saved work is untouched. Pick another page from the menu, or reload to try this one
          again.
        </p>
        <pre className="mono small">{error.message || String(error)}</pre>
        <Button onClick={reloadPage}>Reload</Button>
      </section>
    );
  }
}
