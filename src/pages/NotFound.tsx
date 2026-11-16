import { Link } from 'react-router-dom';
import { Icon } from '../components/ui/Icon';
import { DemoTag } from '../components/ui/StatusPill';
import { useDocumentTitle } from '../lib/useDocumentTitle';

export function NotFound() {
  useDocumentTitle('Page not found');

  return (
    <div className="not-found">
      <div className="not-found__card">
        <div className="not-found__mark" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
          <span />
          <span />
        </div>
        <p className="eyebrow eyebrow--accent">404 · Route not found</p>
        <h1>
          This lattice ends <em className="serif-italic">here.</em>
        </h1>
        <p>
          The page you asked for does not exist in this demo. That is a routing gap, not a finding
          about row-level security.
        </p>
        <div className="not-found__actions">
          <Link to="/app" className="btn btn--primary btn--md">
            <Icon name="grid" size={17} />
            <span>Open the demo workspace</span>
          </Link>
          <Link to="/" className="btn btn--secondary btn--md">
            <Icon name="arrow-left" size={17} />
            <span>Back to the landing page</span>
          </Link>
        </div>
        <div className="not-found__foot">
          <DemoTag />
          <span className="muted small">Local demo · no database connection</span>
        </div>
      </div>
    </div>
  );
}
