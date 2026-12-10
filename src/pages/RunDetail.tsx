import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import { Icon } from '../components/ui/Icon';
import { DemoTag, PrivilegedNote, StatusPill } from '../components/ui/StatusPill';
import { EmptyState } from '../components/ui/EmptyState';
import { MissingRecord } from '../components/workspace/MissingRecord';
import { OutcomeSegments } from '../components/workspace/OutcomeSegments';
import { useDemo } from '../state/DemoStore';
import { useToast } from '../state/ToastProvider';
import { IDENTITY_BY_ID } from '../data/fixtures';
import {
  evidenceLabels,
  observationSourceLabels,
  observedLabels,
  outcomeLabels,
  summarizeResults,
} from '../lib/classify';
import { formatDateTime } from '../lib/format';
import { cx } from '../lib/cx';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import type { Outcome } from '../lib/types';

const SIMULATION_WINDOW_MS = 4600;

export function RunDetail() {
  const { runId = '' } = useParams();
  const navigate = useNavigate();
  const { state, startRun, toggleFlag } = useDemo();
  const { pushToast } = useToast();
  const run = state.runs.find((item) => item.id === runId);
  const suite = state.suites.find((item) => item.id === run?.suiteId);
  const project = state.projects.find((item) => item.id === run?.projectId);
  useDocumentTitle(run ? `Run ${run.id}` : 'Demo run');

  const [now, setNow] = useState(() => Date.now());
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | Outcome>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const previousStatus = useRef(run?.status);

  useEffect(() => {
    if (!run || run.status !== 'running') return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [run]);

  useEffect(() => {
    if (!run) return;
    if (previousStatus.current === 'running' && run.status === 'complete') {
      pushToast(`${run.id} demo run complete. Review the simulated evidence before drawing conclusions.`, 'success');
    }
    previousStatus.current = run.status;
  }, [run, pushToast]);

  if (!run) {
    return <MissingRecord kind="run" backTo="/app/runs" backLabel="Back to runs" />;
  }

  const summary = summarizeResults(run.results);
  const elapsed = Math.max(0, now - new Date(run.startedAt).getTime());
  const progressPct =
    run.status === 'complete'
      ? 100
      : Math.max(3, Math.min(97, Math.round((elapsed / SIMULATION_WINDOW_MS) * 100)));

  const filters: { value: 'all' | Outcome; label: string; count: number }[] = [
    { value: 'all', label: 'All checks', count: run.results.length },
    { value: 'pass', label: outcomeLabels.pass, count: summary.pass },
    { value: 'review', label: outcomeLabels.review, count: summary.review },
    { value: 'fail', label: outcomeLabels.fail, count: summary.fail },
    { value: 'not-tested', label: outcomeLabels['not-tested'], count: summary.notTested },
    { value: 'privileged', label: outcomeLabels.privileged, count: summary.privileged },
  ];

  const visibleResults =
    outcomeFilter === 'all'
      ? run.results
      : run.results.filter((result) => result.outcome === outcomeFilter);

  const runAgain = () => {
    if (!suite) return;
    const next = startRun(suite.id);
    if (next) {
      pushToast(`${next.id} started with the same fictional fixtures.`, 'info');
      navigate(`/app/runs/${next.id}`);
    }
  };

  return (
    <div className="page">
      <div className="back-row">
        <Link className="back-link" to="/app/runs">
          <Icon name="arrow-left" size={15} />
          All demo runs
        </Link>
      </div>

      <PageHeader
        eyebrow={`Demo run · ${suite?.name ?? 'suite'}`}
        title={<span className="mono page-head__id">{run.id}</span>}
        description={`A simulated run against ${project?.tables.length ?? 0} fictional tables. Every observation below is DEMO data generated in this browser.`}
        meta={
          <>
            <DemoTag />
            <span className="chip chip--muted mono">mode: {run.executionMode}</span>
            {suite ? (
              <Link to={`/app/suites/${suite.id}`} className="quiet-link">
                {suite.name}
              </Link>
            ) : null}
            {project ? (
              <Link to={`/app/projects/${project.id}`} className="quiet-link">
                {project.name}
              </Link>
            ) : null}
            <span>Started {formatDateTime(run.startedAt)}</span>
            <span className={`chip ${run.status === 'running' ? 'chip--accent' : 'chip--good'}`}>
              {run.status === 'running' ? 'Simulating…' : 'Demo complete'}
            </span>
          </>
        }
        actions={
          <>
            <Link
              to={`/app/reports?run=${run.id}`}
              className="btn btn--secondary btn--md"
              aria-disabled={run.status === 'running'}
              onClick={(event) => {
                if (run.status === 'running') {
                  event.preventDefault();
                  pushToast('Let the simulated run finish before building its report.', 'info');
                }
              }}
            >
              <Icon name="file" size={17} />
              <span>Build report</span>
            </Link>
            <Button variant="secondary" icon="play" onClick={runAgain} disabled={!suite}>
              Run again
            </Button>
          </>
        }
      />

      <div className="callout callout--quiet">
        <Icon name="info" size={18} />
        <p>
          <strong>
            Execution mode: <span className="mono">{run.executionMode}</span>.
          </strong>{' '}
          {run.provenance.description} Outcomes are seeded deterministically from fictional
          scenario IDs so the same inputs remain reproducible. This is simulated evidence only, not
          pgTAP or database output.
        </p>
      </div>

      {run.status === 'running' ? (
        <section className="panel run-progress" aria-labelledby="run-progress-heading">
          <div className="run-progress__head">
            <div>
              <p className="eyebrow">Simulation in progress</p>
              <h2 className="panel__title" id="run-progress-heading">
                Reading fictional evidence
              </h2>
              <p className="panel__description">
                {run.results.length} checks are being classified against authored intent. This
                panel updates locally; it is not a live database operation.
              </p>
            </div>
            <DemoTag label="SIMULATING" />
          </div>
          <div
            className="progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPct}
            aria-label="Simulated demo run progress"
          >
            <span className="progress__bar" style={{ width: `${progressPct}%` }} />
          </div>
          <div className="run-progress__foot">
            <span className="mono">{progressPct}% simulated</span>
            <span className="muted small">No credentials · no SQL · no network</span>
          </div>
          <ol className="run-steps">
            <li className="is-done">
              <Icon name="check" size={14} />
              Resolve fixed demo identities
            </li>
            <li className={progressPct > 30 ? 'is-active' : undefined}>
              <span className="run-steps__dot" aria-hidden="true" />
              Read fictional fixtures and policy intent
            </li>
            <li className={progressPct > 65 ? 'is-active' : undefined}>
              <span className="run-steps__dot" aria-hidden="true" />
              Classify observation and evidence strength
            </li>
          </ol>
          <p className="muted small" aria-live="polite">
            You can leave this page; the local simulation continues and the record is marked
            complete when it finishes.
          </p>
        </section>
      ) : (
        <>
          <section className="panel run-summary" aria-labelledby="run-summary-heading">
            <div className="panel__head panel__head--split">
              <div>
                <p className="eyebrow">Simulated signal</p>
                <h2 className="panel__title" id="run-summary-heading">
                  Decided agreement
                </h2>
              </div>
              <span className="mono muted">Timing not measured in demo mode</span>
            </div>
            <div className="suite-signal__body">
              <div className="agreement-figure">
                <strong>{summary.decided > 0 ? summary.agreementPct : '—'}</strong>
                <span>{summary.decided > 0 ? '% agree' : 'none decided'}</span>
              </div>
              <div className="suite-signal__detail">
                <OutcomeSegments summary={summary} />
                <dl className="signal-stats">
                  <div>
                    <dt>Agrees</dt>
                    <dd>{summary.pass}</dd>
                  </div>
                  <div>
                    <dt>Review</dt>
                    <dd>{summary.review}</dd>
                  </div>
                  <div>
                    <dt>Mismatch</dt>
                    <dd>{summary.fail}</dd>
                  </div>
                  <div>
                    <dt>Not tested</dt>
                    <dd>{summary.notTested}</dd>
                  </div>
                  <div>
                    <dt>Privileged</dt>
                    <dd>{summary.privileged}</dd>
                  </div>
                </dl>
                <p className="suite-signal__note">
                  Agreement is decided checks that agree: pass ÷ (pass + mismatch). Review items
                  stay unconfirmed and are excluded, as are not-tested and privileged rows. A
                  mismatch is an investigative signal, not a vulnerability verdict.
                </p>
              </div>
            </div>
          </section>

          <section className="panel" aria-labelledby="run-results-heading">
            <div className="panel__head panel__head--split">
              <div>
                <p className="eyebrow">Evidence ledger</p>
                <h2 className="panel__title" id="run-results-heading">
                  Results by scenario
                </h2>
                <p className="panel__description">
                  Select a row’s details to read the recorded rationale and evidence notes.
                </p>
              </div>
              {suite ? (
                <Link
                  to={`/app/suites/${suite.id}?tab=matrix`}
                  className="btn btn--ghost btn--sm"
                >
                  <span>Open suite matrix</span>
                  <Icon name="arrow-right" size={15} />
                </Link>
              ) : null}
            </div>

            <div className="outcome-tabs" role="group" aria-label="Filter results by outcome">
              {filters.map((filter) => (
                <button
                  key={filter.value}
                  type="button"
                  className={cx('outcome-filter', outcomeFilter === filter.value && 'is-active')}
                  aria-pressed={outcomeFilter === filter.value}
                  onClick={() => setOutcomeFilter(filter.value)}
                >
                  {filter.label}
                  <span className="outcome-filter__count">{filter.count}</span>
                </button>
              ))}
            </div>

            {visibleResults.length === 0 ? (
              <EmptyState
                compact
                icon="filter"
                title="No results in this outcome"
                description="Clear the filter to return to every check in this demo run."
                action={
                  <Button variant="secondary" size="sm" onClick={() => setOutcomeFilter('all')}>
                    Show all checks
                  </Button>
                }
              />
            ) : (
              <div className="table-scroll" role="region" aria-label="Scrollable table" tabIndex={0}>
                <table className="data results-table">
                  <caption className="sr-only">
                    Simulated demo results for {run.id}. Observed values are fictional.
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Object</th>
                      <th scope="col">Identity</th>
                      <th scope="col">Expected</th>
                      <th scope="col">Observed</th>
                      <th scope="col">Evidence</th>
                      <th scope="col">Provenance</th>
                      <th scope="col">Outcome</th>
                      <th scope="col">
                        <span className="sr-only">Row actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleResults.map((result) => {
                      const identity = IDENTITY_BY_ID[result.identityId];
                      const detailId = `result-detail-${result.scenarioId}`;
                      const isOpen = expandedId === result.scenarioId;
                      const liveScenario = state.scenarios.find(
                        (scenario) => scenario.id === result.scenarioId,
                      );
                      const scenarioExists = Boolean(liveScenario);
                      const liveFlag = liveScenario?.flagged ?? result.flagged;
                      return (
                        <Fragment key={result.scenarioId}>
                          <tr className={cx(liveFlag && 'is-flagged', isOpen && 'is-expanded')}>
                            <th scope="row">
                              <span className="table-stack">
                                <span className="mono">{result.table}</span>
                                <small>
                                  <span className={`op-tag op-tag--${result.operation.toLowerCase()}`}>
                                    {result.operation}
                                  </span>
                                </small>
                              </span>
                            </th>
                            <td>
                              <span className="table-identity">
                                <span className="avatar avatar--xs" aria-hidden="true">
                                  {identity?.monogram ?? '??'}
                                </span>
                                {identity?.shortLabel ?? result.identityId}
                              </span>
                            </td>
                            <td>
                              <span className={`intent-tag intent-tag--${result.expected}`}>
                                {result.expected === 'allow' ? 'Allow' : 'Deny'}
                              </span>
                            </td>
                            <td>{observedLabels[result.actual]}</td>
                            <td>
                              <span className={`evidence-tag evidence-tag--${result.evidence}`}>
                                {evidenceLabels[result.evidence]}
                              </span>
                            </td>
                            <td className="small">
                              {observationSourceLabels[result.provenance.source]}
                            </td>
                            <td>
                              <StatusPill outcome={result.outcome} />
                            </td>
                            <td>
                              <span className="row-actions">
                                <button
                                  type="button"
                                  className={cx('icon-btn', liveFlag && 'is-active')}
                                  aria-pressed={liveFlag}
                                  title={liveFlag ? 'Remove review flag' : 'Flag for review'}
                                  onClick={() => {
                                    toggleFlag(result.scenarioId);
                                    pushToast(
                                      liveFlag
                                        ? 'Review flag removed from this demo check.'
                                        : 'Check flagged for review. No data left this browser.',
                                      'info',
                                    );
                                  }}
                                >
                                  <Icon name="flag" size={15} />
                                  <span className="sr-only">
                                    {liveFlag ? 'Unflag' : 'Flag'} {result.table}{' '}
                                    {result.operation}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn"
                                  aria-expanded={isOpen}
                                  aria-controls={detailId}
                                  title={isOpen ? 'Hide evidence details' : 'Show evidence details'}
                                  onClick={() =>
                                    setExpandedId((current) =>
                                      current === result.scenarioId ? null : result.scenarioId,
                                    )
                                  }
                                >
                                  <Icon
                                    name="chevron-down"
                                    size={15}
                                    className={isOpen ? 'rotate-180' : undefined}
                                  />
                                  <span className="sr-only">
                                    {isOpen ? 'Hide' : 'Show'} evidence for {result.table}{' '}
                                    {result.operation}
                                  </span>
                                </button>
                              </span>
                            </td>
                          </tr>
                          {isOpen ? (
                            <tr className="result-detail-row" id={detailId}>
                              <td colSpan={8}>
                                <div className="result-detail">
                                  <div>
                                    <h3>Why this expectation</h3>
                                    <p>{result.rationale}</p>
                                  </div>
                                  <div>
                                    <h3>Evidence notes</h3>
                                    <p>{result.evidenceNotes}</p>
                                    <p className="muted small">
                                      Evidence tier:{' '}
                                      <strong>{evidenceLabels[result.evidence]}</strong> ·
                                      Observation: <strong>{observedLabels[result.actual]}</strong>{' '}
                                      · Provenance:{' '}
                                      <strong>
                                        {observationSourceLabels[result.provenance.source]}
                                      </strong>
                                    </p>
                                    <p className="muted small">{result.provenance.description}</p>
                                  </div>
                                  <div className="result-detail__meta">
                                    <span className="mono small">{result.scenarioId}</span>
                                    <span className="result-detail__links">
                                      {scenarioExists && suite ? (
                                        <Link
                                          to={`/app/suites/${suite.id}?tab=matrix&cell=${result.scenarioId}`}
                                          className="quiet-link"
                                        >
                                          Inspect in matrix
                                          <Icon name="arrow-up-right" size={13} />
                                        </Link>
                                      ) : null}
                                      <span className={`chip ${liveFlag ? 'chip--warn' : ''}`}>
                                        {liveFlag ? 'Flagged for review' : 'Not flagged'}
                                      </span>
                                    </span>
                                  </div>
                                  {result.outcome === 'privileged' ? (
                                    <div className="callout callout--privileged result-detail__note">
                                      <Icon name="lock" size={17} />
                                      <p>
                                        Service role bypasses RLS. This row is context, not a scored
                                        pass or failure. Test the same operation with a normal
                                        identity to learn anything about policy.
                                      </p>
                                    </div>
                                  ) : null}
                                  {result.outcome === 'review' ? (
                                    <div className="callout callout--review result-detail__note">
                                      <Icon name="eye" size={17} />
                                      <p>
                                        This observation cannot be called safe or unsafe. Unknown
                                        results and missing evidence stay in review.
                                      </p>
                                    </div>
                                  ) : null}
                                </div>
                              </td>
                            </tr>
                          ) : null}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <PrivilegedNote />
          </section>

          <div className="run-footer-actions">
            <Link to="/app/runs" className="btn btn--ghost btn--md">
              <Icon name="arrow-left" size={16} />
              <span>All demo runs</span>
            </Link>
            <div>
              <Link to={`/app/reports?run=${run.id}`} className="btn btn--secondary btn--md">
                <Icon name="file" size={17} />
                <span>Preview report</span>
              </Link>
              <Button icon="play" onClick={runAgain} disabled={!suite}>
                Run again
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
