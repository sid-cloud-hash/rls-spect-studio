import { Component, type ErrorInfo, type ReactNode } from 'react';
import { STORAGE_KEY, pruneBackups } from '../../lib/demoState';
import { Button } from './Button';

function reloadPage(): void {
  window.location.reload();
}

/** Root boundary: a render error shows a readable message instead of a blank page. */
export class ErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null; resetError: string | null }
> {
  override state: { error: Error | null; resetError: string | null } = {
    error: null,
    resetError: null,
  };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }

  resetLocalData = () => {
    let storage: Storage;
    let raw: string | null;
    try {
      storage = window.localStorage;
      raw = storage.getItem(STORAGE_KEY);
    } catch {
      this.setState({ resetError: 'Could not read saved work. Reset did not run.' });
      return;
    }

    let backupKey: string | undefined;
    if (raw !== null) {
      try {
        let timestamp = Date.now();
        do {
          backupKey = `${STORAGE_KEY}:backup-${timestamp++}`;
        } while (storage.getItem(backupKey) !== null);
        storage.setItem(backupKey, raw);
      } catch {
        this.setState({
          resetError: 'Could not back up your saved work. Nothing was cleared.',
        });
        return;
      }

      try {
        storage.removeItem(STORAGE_KEY);
      } catch {
        this.setState({
          resetError: 'Could not clear your saved work. The backup is still in this browser.',
        });
        return;
      }
      pruneBackups(storage, undefined, backupKey);
    }

    reloadPage();
  };

  override render() {
    const { error, resetError } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="not-found" role="alert">
        <div className="not-found__card">
          <p className="eyebrow eyebrow--accent">Something went wrong</p>
          <h1>This view could not be displayed.</h1>
          <p>
            The workbench hit an unexpected error. Reloading often helps. If it keeps happening,
            saved local data may be damaged. Reset makes a browser backup before clearing saved
            data and reloading the demo fixtures.
          </p>
          <pre className="mono small">{error.message || String(error)}</pre>
          {resetError ? <p className="callout callout--review" role="status">{resetError}</p> : null}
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
