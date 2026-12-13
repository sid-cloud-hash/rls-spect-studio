import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../ui/Icon';
import { Button } from '../ui/Button';
import { DemoTag } from '../ui/StatusPill';

type PreviewState = 'allowed' | 'denied' | 'mismatch' | 'review' | 'untested';

interface PreviewCell {
  id: string;
  table: string;
  operation: string;
  identity: string;
  identityShort: string;
  state: PreviewState;
  expected: 'allow' | 'deny';
  observed: string;
  rationale: string;
  evidence: string;
}

const identities = [
  { key: 'anon', label: 'Anon', full: 'Anon visitor' },
  { key: 'user-a', label: 'User A', full: 'User A · Ana Ruiz' },
  { key: 'user-b', label: 'User B', full: 'User B · Ben Ito' },
  { key: 'editor', label: 'Editor', full: 'Ops editor' },
];

const rows = [
  { table: 'orders', operation: 'SELECT' },
  { table: 'profiles', operation: 'UPDATE' },
  { table: 'invoices', operation: 'SELECT' },
  { table: 'support_notes', operation: 'SELECT' },
];

const cells: PreviewCell[] = [
  {
    id: 'orders-anon',
    table: 'orders',
    operation: 'SELECT',
    identity: 'Anon visitor',
    identityShort: 'Anon',
    state: 'denied',
    expected: 'deny',
    observed: 'Denied',
    rationale: 'No public read grant exists on shop.orders.',
    evidence: 'Strong demo trace · 0 rows returned',
  },
  {
    id: 'orders-a',
    table: 'orders',
    operation: 'SELECT',
    identity: 'User A · Ana Ruiz',
    identityShort: 'User A',
    state: 'allowed',
    expected: 'allow',
    observed: 'Allowed',
    rationale: 'The owner predicate matches Ana’s customer id.',
    evidence: 'Strong demo trace · 1 owned row returned',
  },
  {
    id: 'orders-b',
    table: 'orders',
    operation: 'SELECT',
    identity: 'User B · Ben Ito',
    identityShort: 'User B',
    state: 'mismatch',
    expected: 'deny',
    observed: 'Allowed',
    rationale:
      'Ben is a different customer, yet a row came back. The fixture does not capture which predicate branch produced it. This is a mismatch for a human to review — not a vulnerability verdict.',
    evidence: 'Partial demo trace · policy branch missing',
  },
  {
    id: 'orders-editor',
    table: 'orders',
    operation: 'SELECT',
    identity: 'Ops editor',
    identityShort: 'Editor',
    state: 'untested',
    expected: 'allow',
    observed: 'Not run',
    rationale:
      'The editor read grant is defined but has not been observed in this preview. Unknown stays open.',
    evidence: 'No demo trace captured',
  },
  {
    id: 'profiles-anon',
    table: 'profiles',
    operation: 'UPDATE',
    identity: 'Anon visitor',
    identityShort: 'Anon',
    state: 'denied',
    expected: 'deny',
    observed: 'Denied',
    rationale: 'Anonymous visitors have no profile update policy.',
    evidence: 'Strong demo trace · update rejected',
  },
  {
    id: 'profiles-a',
    table: 'profiles',
    operation: 'UPDATE',
    identity: 'User A · Ana Ruiz',
    identityShort: 'User A',
    state: 'allowed',
    expected: 'allow',
    observed: 'Allowed',
    rationale: 'Ana may update the profile she owns.',
    evidence: 'Strong demo trace · using and with check agree',
  },
  {
    id: 'profiles-b',
    table: 'profiles',
    operation: 'UPDATE',
    identity: 'User B · Ben Ito',
    identityShort: 'User B',
    state: 'denied',
    expected: 'deny',
    observed: 'Denied',
    rationale: 'Ben has no path to Ana’s profile.',
    evidence: 'Strong demo trace · 0 rows updated',
  },
  {
    id: 'profiles-editor',
    table: 'profiles',
    operation: 'UPDATE',
    identity: 'Ops editor',
    identityShort: 'Editor',
    state: 'review',
    expected: 'allow',
    observed: 'Unknown',
    rationale: 'The intended staff grant has no observation in the fixture.',
    evidence: 'No demo trace · remains review',
  },
  {
    id: 'invoices-anon',
    table: 'invoices',
    operation: 'SELECT',
    identity: 'Anon visitor',
    identityShort: 'Anon',
    state: 'denied',
    expected: 'deny',
    observed: 'Denied',
    rationale: 'Billing documents never have an anonymous read path.',
    evidence: 'Strong demo trace · 0 rows returned',
  },
  {
    id: 'invoices-a',
    table: 'invoices',
    operation: 'SELECT',
    identity: 'User A · Ana Ruiz',
    identityShort: 'User A',
    state: 'denied',
    expected: 'deny',
    observed: 'Denied',
    rationale: 'In this fixture, invoice reads flow through a separate billing role.',
    evidence: 'Strong demo trace · 0 rows returned',
  },
  {
    id: 'invoices-b',
    table: 'invoices',
    operation: 'SELECT',
    identity: 'User B · Ben Ito',
    identityShort: 'User B',
    state: 'denied',
    expected: 'deny',
    observed: 'Denied',
    rationale: 'Ben cannot read a billing document for another customer.',
    evidence: 'Strong demo trace · 0 rows returned',
  },
  {
    id: 'invoices-editor',
    table: 'invoices',
    operation: 'SELECT',
    identity: 'Ops editor',
    identityShort: 'Editor',
    state: 'review',
    expected: 'allow',
    observed: 'Denied',
    rationale:
      'Support expects invoice lookup, but the observation denied it. A workflow mismatch needs an owner — not a security headline.',
    evidence: 'Strong demo trace · 0 rows returned',
  },
  {
    id: 'notes-anon',
    table: 'support_notes',
    operation: 'SELECT',
    identity: 'Anon visitor',
    identityShort: 'Anon',
    state: 'denied',
    expected: 'deny',
    observed: 'Denied',
    rationale: 'Internal notes have no anonymous read path.',
    evidence: 'Strong demo trace · 0 rows returned',
  },
  {
    id: 'notes-a',
    table: 'support_notes',
    operation: 'SELECT',
    identity: 'User A · Ana Ruiz',
    identityShort: 'User A',
    state: 'denied',
    expected: 'deny',
    observed: 'Denied',
    rationale: 'Customers cannot read the internal notes about their account.',
    evidence: 'Strong demo trace · 0 rows returned',
  },
  {
    id: 'notes-b',
    table: 'support_notes',
    operation: 'SELECT',
    identity: 'User B · Ben Ito',
    identityShort: 'User B',
    state: 'denied',
    expected: 'deny',
    observed: 'Denied',
    rationale: 'No customer read policy exists by design.',
    evidence: 'Strong demo trace · 0 rows returned',
  },
  {
    id: 'notes-editor',
    table: 'support_notes',
    operation: 'SELECT',
    identity: 'Ops editor',
    identityShort: 'Editor',
    state: 'allowed',
    expected: 'allow',
    observed: 'Allowed',
    rationale: 'The editor grant is deliberately scoped to customer care notes.',
    evidence: 'Strong demo trace · 3 fixture notes returned',
  },
];

const stateLabel: Record<PreviewState, string> = {
  allowed: 'Allowed',
  denied: 'Denied',
  mismatch: 'Mismatch',
  review: 'Review',
  untested: 'Not tested',
};

const statePill: Record<PreviewState, string> = {
  allowed: 'status-pill--pass',
  denied: 'status-pill--pass',
  mismatch: 'status-pill--fail',
  review: 'status-pill--review',
  untested: 'status-pill',
};

function CellIcon({ state }: { state: PreviewState }) {
  if (state === 'allowed') return <Icon name="check" size={14} />;
  if (state === 'denied') return <Icon name="minus" size={14} />;
  if (state === 'review' || state === 'mismatch') return <Icon name="alert" size={14} />;
  return <span className="preview-cell__dot" />;
}

export function LandingDemo() {
  const [selectedId, setSelectedId] = useState('orders-b');
  const [phase, setPhase] = useState<'idle' | 'running' | 'done'>('idle');
  const [progress, setProgress] = useState(0);

  const selected = cells.find((cell) => cell.id === selectedId) ?? cells[0];

  const summary = useMemo(() => {
    const allowed = cells.filter((cell) => cell.state === 'allowed').length;
    const denied = cells.filter((cell) => cell.state === 'denied').length;
    const review = cells.filter((cell) => cell.state === 'review').length;
    const mismatch = cells.filter((cell) => cell.state === 'mismatch').length;
    const untested = cells.filter((cell) => cell.state === 'untested').length;
    return {
      agree: allowed + denied,
      review,
      mismatch,
      untested,
      agreementPct:
        allowed + denied + mismatch > 0
          ? Math.round(((allowed + denied) / (allowed + denied + mismatch)) * 100)
          : 0,
    };
  }, []);

  useEffect(() => {
    if (phase !== 'running') return;
    if (
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      document.documentElement.dataset.motion === 'reduced'
    ) {
      setProgress(100);
      setPhase('done');
      return;
    }

    let current = 6;
    const timer = window.setInterval(() => {
      current = Math.min(100, current + 7);
      setProgress(current);
      if (current >= 100) {
        window.clearInterval(timer);
        setPhase('done');
      }
    }, 95);
    return () => { window.clearInterval(timer); };
  }, [phase]);

  const runDemo = () => {
    if (phase === 'running') return;
    setProgress(0);
    setPhase('running');
  };

  const step =
    progress < 28
      ? 'Reading local fixtures'
      : progress < 62
        ? 'Comparing intent to observations'
        : progress < 95
          ? 'Classifying evidence'
          : 'Demo run complete';

  return (
    <div className="preview-shell">
      <div className="preview-shell__head">
        <div>
          <p className="preview-shell__eyebrow">
            <span className="preview-shell__live" aria-hidden="true" />
            Interactive preview · local fixtures
          </p>
          <h3>Click a cell. Read the reasoning.</h3>
        </div>
        <DemoTag />
      </div>

      <div className="preview-matrix-wrap">
        <table className="preview-matrix">
          <caption className="sr-only">
            Interactive demo access matrix. Rows are table operations; columns are demo
            identities. Select a cell to inspect expected and simulated observed access.
          </caption>
          <thead>
            <tr>
              <th scope="col">table · op</th>
              {identities.map((identity) => (
                <th scope="col" key={identity.key}>
                  {identity.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.table}-${row.operation}`}>
                <th scope="row">
                  <b>{row.table}</b>
                  <span>{row.operation}</span>
                </th>
                {identities.map((identity) => {
                  const cell = cells.find(
                    (candidate) =>
                      candidate.table === row.table &&
                      candidate.operation === row.operation &&
                      candidate.identityShort === identity.label,
                  );
                  if (!cell) {
                    return (
                      <td key={identity.key}>
                        <span className="preview-cell preview-cell--empty">—</span>
                      </td>
                    );
                  }
                  return (
                    <td key={identity.key}>
                      <button
                        type="button"
                        className={`preview-cell preview-cell--${cell.state}`}
                        aria-label={`${cell.table} ${cell.operation} for ${cell.identity}: ${stateLabel[cell.state]}. Show details.`}
                        aria-pressed={selectedId === cell.id}
                        onClick={() => { setSelectedId(cell.id); }}
                      >
                        <CellIcon state={cell.state} />
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="preview-legend" aria-hidden="true">
        <span className="preview-legend__item preview-legend__item--allowed">Allowed</span>
        <span className="preview-legend__item preview-legend__item--denied">Denied</span>
        <span className="preview-legend__item preview-legend__item--review">Review</span>
        <span className="preview-legend__item preview-legend__item--untested">Not tested</span>
      </div>

      <div className="preview-detail" aria-live="polite">
        <div className="preview-detail__head">
          <span className="mono">
            {selected.table} · {selected.operation}
          </span>
          <span className="preview-detail__identity">{selected.identity}</span>
          <span className={`status-pill ${statePill[selected.state]}`}>
            <span className="status-pill__dot" aria-hidden="true" />
            {stateLabel[selected.state]}
          </span>
        </div>
        <div className="preview-detail__grid">
          <div>
            <span className="preview-detail__label">Expected</span>
            <span className={`preview-detail__value preview-detail__value--${selected.expected}`}>
              {selected.expected === 'allow' ? 'Allow' : 'Deny'}
            </span>
          </div>
          <div>
            <span className="preview-detail__label">Simulated observed</span>
            <span className="preview-detail__value">{selected.observed}</span>
          </div>
          <div className="preview-detail__evidence">
            <span className="preview-detail__label">Evidence</span>
            <span>{selected.evidence}</span>
          </div>
        </div>
        <p className="preview-detail__rationale">{selected.rationale}</p>
        <div className="preview-detail__foot">
          <span className="small text-faint">
            Simulated from local fixtures. Not a certification and not a live test.
          </span>
          <Link to="/app/matrix" className="link-arrow">
            Open the workbench matrix <Icon name="arrow-right" size={14} />
          </Link>
        </div>
      </div>

      <div className="preview-run">
        <div className="preview-run__copy">
          <span className="preview-run__title">Run the 16-check preview</span>
          <span className="small text-faint">
            {phase === 'running'
              ? step
              : 'Deterministic demo outcomes. Nothing leaves this page.'}
          </span>
        </div>
        <Button
          variant={phase === 'done' ? 'secondary' : 'primary'}
          size="sm"
          {...(phase === 'running' ? {} : { icon: 'play' as const })}
          onClick={runDemo}
          disabled={phase === 'running'}
        >
          {phase === 'running' ? 'Simulating…' : phase === 'done' ? 'Run again' : 'Simulate run'}
        </Button>
      </div>

      {phase !== 'idle' ? (
        <div className="preview-progress" role="group" aria-label="Demo run progress">
          <div className="preview-progress__bar">
            <span style={{ width: `${progress}%` }} />
          </div>
          <div className="preview-progress__foot" aria-live="polite">
            <span className="mono">{progress}%</span>
            <span>{phase === 'done' ? 'Demo run complete' : step}</span>
          </div>
        </div>
      ) : null}

      {phase === 'done' ? (
        <div className="preview-summary" aria-live="polite">
          <div>
            <span className="preview-summary__value">{summary.agreementPct}%</span>
            <span className="preview-summary__label">decided agreement</span>
          </div>
          <span className="preview-summary__stat">{summary.agree} agree</span>
          <span className="preview-summary__stat preview-summary__stat--review">
            {summary.review} review
          </span>
          <span className="preview-summary__stat preview-summary__stat--fail">
            {summary.mismatch} mismatch
          </span>
          <span className="preview-summary__stat">{summary.untested} not tested</span>
          <DemoTag />
        </div>
      ) : null}
    </div>
  );
}
