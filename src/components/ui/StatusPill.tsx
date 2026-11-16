import { outcomeLabels, outcomeShortLabels } from '../../lib/classify';
import { cx } from '../../lib/cx';
import type { Outcome } from '../../lib/types';

export function StatusPill({
  outcome,
  full = false,
  className,
}: {
  outcome: Outcome;
  full?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cx('status-pill', `status-pill--${outcome}`, className)}
      title={outcomeLabels[outcome]}
    >
      <span className="status-pill__dot" aria-hidden="true" />
      {full ? outcomeLabels[outcome] : outcomeShortLabels[outcome]}
    </span>
  );
}

export function DemoTag({ className, label = 'DEMO' }: { className?: string; label?: string }) {
  return (
    <span
      className={cx('demo-tag', className)}
      title="Fictional local demo data — no database was queried."
    >
      {label}
    </span>
  );
}

export function StaticTag({ label = 'STATIC IMPORT' }: { label?: string }) {
  return (
    <span className="static-tag" title="Parsed from supplied .sql files. Not a runtime RLS test.">
      {label}
    </span>
  );
}

export function PrivilegedNote() {
  return (
    <span className="privileged-note">
      <span className="privileged-note__bar" aria-hidden="true" />
      Service role bypasses RLS · excluded from scoring
    </span>
  );
}
