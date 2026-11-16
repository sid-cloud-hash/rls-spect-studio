import type { RunSummary } from '../../lib/types';

export function OutcomeSegments({
  summary,
  label,
}: {
  summary: RunSummary;
  label?: string;
}) {
  const description =
    label ??
    `${summary.pass} agree, ${summary.fail} mismatch, ${summary.review} need review, ${summary.notTested} not tested. Privileged checks are excluded.`;

  return (
    <span className="outcome-segments" role="img" aria-label={description}>
      {summary.pass > 0 ? (
        <span className="outcome-segments__seg segment--pass" style={{ flexGrow: summary.pass }} />
      ) : null}
      {summary.fail > 0 ? (
        <span className="outcome-segments__seg segment--fail" style={{ flexGrow: summary.fail }} />
      ) : null}
      {summary.review > 0 ? (
        <span
          className="outcome-segments__seg segment--review"
          style={{ flexGrow: summary.review }}
        />
      ) : null}
      {summary.notTested > 0 ? (
        <span
          className="outcome-segments__seg segment--untested"
          style={{ flexGrow: summary.notTested }}
        />
      ) : null}
      {summary.observed === 0 && summary.notTested === 0 ? (
        <span className="outcome-segments__seg segment--empty" style={{ flexGrow: 1 }} />
      ) : null}
    </span>
  );
}
