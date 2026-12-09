import { Component, type ErrorInfo, type ReactNode } from 'react';
import { STORAGE_KEY } from '../../lib/demoState';
import { Button } from './Button';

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
      const raw = window.localStorage.getItem(STORAGE_KEY);
      // Keep a copy so a reset never destroys the only version of the data.
      if (raw) window.localStorage.setItem(`${STORAGE_KEY}:backup-${Date.now()}`, raw);
      window.localStorage.removeItem(STORAGE_KEY);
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
            storage and reloads the demo fixtures.
          </p>
          <pre className="mono small">{error.message || String(error)}</pre>
          <div className="not-found__actions">
            <Button onClick={() => window.location.reload()}>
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
