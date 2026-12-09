import { Link } from 'react-router-dom';
import { Icon } from '../ui/Icon';
import { cx } from '../../lib/cx';
import { suggestChecks } from '../../lib/sqlImport';
import type { ImportedRlsState, ImportedTable } from '../../lib/types';

const RLS_LABELS: Record<ImportedRlsState, string> = {
  enabled: 'RLS enabled in files',
  disabled: 'RLS disabled in files',
  'not-found': 'No RLS statement in files',
};

const RLS_TITLES: Record<ImportedRlsState, string> = {
  enabled: 'An ENABLE ROW LEVEL SECURITY statement was found. This is static metadata, not a runtime result.',
  disabled: 'A DISABLE ROW LEVEL SECURITY statement was found in the supplied files.',
  'not-found':
    'Neither ENABLE nor DISABLE ROW LEVEL SECURITY was found. This is not the same as disabled.',
};

export function RlsBadge({ state, className }: { state: ImportedRlsState; className?: string }) {
  return (
    <span className={cx('rls-badge', `rls-badge--${state}`, className)} title={RLS_TITLES[state]}>
      <span className="rls-badge__dot" aria-hidden="true" />
      {RLS_LABELS[state]}
    </span>
  );
}

export function PolicyCoverage({
  table,
  projectId,
  suiteId,
  className,
}: {
  table: ImportedTable;
  projectId: string;
  suiteId?: string | undefined;
  className?: string;
}) {
  const suggestions = suggestChecks(table);
  const scope = suiteId
    ? `suite=${encodeURIComponent(suiteId)}`
    : `project=${encodeURIComponent(projectId)}`;

  return (
    <section className={cx('coverage', className)} aria-label={`Coverage hints for ${table.displayName}`}>
      <div className="coverage__head">
        <h4>Operation coverage hints</h4>
        <p>
          Derived from policy commands in the supplied files. These are prompts for expected-access
          checks, not verified results or a security verdict.
        </p>
      </div>
      <ul className="coverage__grid">
        {suggestions.map((suggestion) => (
          <li
            key={suggestion.operation}
            className={cx('coverage__item', suggestion.covered && 'is-covered')}
          >
            <div className="coverage__top">
              <span className="coverage__op mono">{suggestion.operation}</span>
              <span className={cx('chip', suggestion.covered ? 'chip--good' : 'chip--muted')}>
                {suggestion.covered ? 'Policy declared' : 'No matching policy'}
              </span>
            </div>
            <p>{suggestion.hint}</p>
            {suggestion.caveat ? <p className="coverage__caveat">{suggestion.caveat}</p> : null}
            <Link
              className="coverage__cta"
              to={`/app/scenarios/new?${scope}&table=${encodeURIComponent(table.displayName)}&operation=${suggestion.operation}`}
            >
              Suggested {suggestion.operation} test
              <Icon name="arrow-right" size={14} />
            </Link>
          </li>
        ))}
      </ul>
      <p className="coverage__note">
        A missing policy is not proof of a vulnerability. Suggested tests start as unverified
        expected access and remain separate from any local DEMO run.
      </p>
    </section>
  );
}
