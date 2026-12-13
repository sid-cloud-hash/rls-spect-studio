import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import { Icon } from '../components/ui/Icon';
import { DemoTag } from '../components/ui/StatusPill';
import { EmptyState } from '../components/ui/EmptyState';
import { useDemo } from '../state/DemoStore';
import { useToast } from '../state/ToastProvider';
import { IDENTITY_BY_ID } from '../data/fixtures';
import {
  evidenceLabels,
  expectedLabels,
  observationSourceLabels,
  observedLabels,
  outcomeLabels,
  summarizeResults,
} from '../lib/classify';
import { buildReportDocument, reportFileName } from '../lib/report';
import { formatDate, formatDateTime } from '../lib/format';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { cx } from '../lib/cx';
import { downloadText } from '../lib/download';
import { ReportTabs, VerifiedReports, type ReportKind } from './VerifiedReport';

export function Reports() {
  useDocumentTitle('Reports');
  const { state } = useDemo();
  const { pushToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const kind: ReportKind = searchParams.get('type') === 'verified' ? 'verified' : 'demo';

  const changeKind = (next: ReportKind) => {
    if (next === kind) return;
    const params = new URLSearchParams(searchParams);
    if (next === 'verified') {
      params.set('type', 'verified');
      params.delete('run');
    } else {
      params.delete('type');
      params.delete('evidence');
    }
    setSearchParams(params);
  };

  const allRuns = [...state.runs].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const completeRuns = allRuns.filter((run) => run.status === 'complete');
  // A specific report link must never fall back to an unrelated completed run.
  const requestedRunId = searchParams.get('run');
  const requestedRun = state.runs.find((run) => run.id === requestedRunId);
  const selectedRun = requestedRunId === null
    ? completeRuns.at(0)
    : completeRuns.find((run) => run.id === requestedRunId);

  const [preparedBy, setPreparedBy] = useState(state.settings.displayName || 'Demo operator');
  const [includeReviewQueue, setIncludeReviewQueue] = useState(true);
  const [generatedAt, setGeneratedAt] = useState(() => new Date());

  const suite = state.suites.find((item) => item.id === selectedRun?.suiteId);
  const project = state.projects.find((item) => item.id === selectedRun?.projectId);
  const summary = selectedRun ? summarizeResults(selectedRun.results) : null;
  const reviewItems = selectedRun
    ? selectedRun.results.filter(
        (result) => result.outcome === 'review' || result.outcome === 'fail',
      )
    : [];
  const author = preparedBy.trim() || state.settings.displayName || 'Demo operator';
  const verifiedCount = state.evidence.filter((item) => item.status !== 'invalid').length;
  const hasRuns = allRuns.length > 0;
  const runNotFound = requestedRunId !== null && !requestedRun;
  const canChooseAnother = runNotFound && completeRuns.length > 0;
  const noRunsTitle = hasRuns ? 'No completed demo runs yet' : 'No demo runs to report';
  const noRunsDescription = hasRuns
    ? 'Let the current simulation finish, then build its report. Nothing is uploaded or certified.'
    : 'Start a demo run from a suite, then return here to preview its simulated evidence.';

  if (kind === 'verified') {
    return (
      <VerifiedReports
        onKindChange={changeKind}
        demoCount={completeRuns.length}
        verifiedCount={verifiedCount}
      />
    );
  }

  const reportPayload = () =>
    selectedRun
      ? {
          run: selectedRun,
          ...(suite ? { suite } : {}),
          ...(project ? { project } : {}),
          preparedBy: author,
          generatedAt,
          includeReviewQueue,
        }
      : null;

  const printReport = () => {
    if (!selectedRun) return;
    window.print();
  };

  const downloadReport = () => {
    const payload = reportPayload();
    if (!payload) return;
    const markup = buildReportDocument(payload);
    downloadText(reportFileName(payload.run), markup, 'text/html;charset=utf-8');
    pushToast(
      'Standalone demo report downloaded. It contains fictional data and no live results.',
      'success',
    );
  };

  const copySummary = async () => {
    if (!selectedRun || !summary) return;
    const text = [
      `${selectedRun.id} — ${suite?.name ?? 'Demo suite'} (DEMO)`,
      `${project?.name ?? 'Demo project'} · schema ${project?.schema ?? 'demo'}`,
      `Agreement (decided checks): ${summary.decided > 0 ? `${summary.agreementPct}%` : 'none decided'} (${summary.decided} decided, ${summary.review} in review)`,
      `${summary.pass} agree · ${summary.review} review · ${summary.fail} mismatch · ${summary.notTested} not tested · ${summary.privileged} privileged/excluded`,
      'Simulated local demo data. No Supabase database was contacted. Not a security certification.',
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      pushToast('Demo summary copied to the clipboard.', 'success');
    } catch {
      pushToast('Clipboard access is unavailable in this browser. Nothing was copied.', 'error');
    }
  };

  return (
    <div className="page report-page">
      <PageHeader
        eyebrow="Evidence reports"
        title={
          <>
            Turn demo evidence into <em className="serif-italic">a readable record.</em>
          </>
        }
        description="Preview a fictional run, print it to PDF with your browser, or download a standalone HTML report. No report is uploaded anywhere."
        meta={
          <>
            <DemoTag />
            <span>{completeRuns.length} completed demo runs</span>
            <span>Prepared by {state.settings.displayName}</span>
            <span>Local export only</span>
          </>
        }
      />

      <ReportTabs
        kind="demo"
        onChange={changeKind}
        demoCount={completeRuns.length}
        verifiedCount={verifiedCount}
      />

      {requestedRun?.status === 'running' ? (
        <div className="callout callout--review">
          <Icon name="clock" size={18} />
          <p>
            {requestedRun.id} is still simulating. Reports are only available for completed demo
            runs. <Link to={`/app/runs/${requestedRun.id}`}>View progress</Link>.
          </p>
        </div>
      ) : null}

      <div className="callout callout--quiet">
        <Icon name="shield" size={18} />
        <p>
          Every report is explicitly a <strong>DEMO</strong> and describes fictional
          observations. It is not a penetration test, compliance certificate or guarantee that an
          RLS setup is secure.
        </p>
      </div>

      {!selectedRun ? (
        requestedRun?.status !== 'running' && (
          <div className="panel">
            <EmptyState
              icon="file"
              title={runNotFound ? 'Requested demo run not found' : noRunsTitle}
              description={runNotFound
                ? 'This link does not match a demo run in this workspace. No report has been opened.'
                : noRunsDescription}
              action={canChooseAnother ? (
                <Link to="/app/reports" className="btn btn--primary btn--md">
                  Choose a completed run
                </Link>
              ) : (
                <Link to="/app/runs" className="btn btn--primary btn--md">
                  <Icon name="activity" size={17} />
                  <span>Go to demo runs</span>
                </Link>
              )}
            />
          </div>
        )
      ) : (
        <div className="report-layout">
          <aside className="panel report-controls" aria-labelledby="report-controls-heading">
            <div className="panel__head">
              <p className="eyebrow">Controls</p>
              <h2 className="panel__title panel__title--sm" id="report-controls-heading">
                Report settings
              </h2>
            </div>

            <div className="form-stack">
              <div className="field">
                <label htmlFor="report-run">Demo run</label>
                <select
                  id="report-run"
                  value={selectedRun.id}
                  onChange={(event) => {
                    const params = new URLSearchParams(searchParams);
                    params.set('run', event.target.value);
                    setSearchParams(params);
                    setGeneratedAt(new Date());
                  }}
                >
                  {completeRuns.map((run) => {
                    const runSuite = state.suites.find((item) => item.id === run.suiteId);
                    return (
                      <option key={run.id} value={run.id}>
                        {run.id} · {runSuite?.name ?? 'Demo suite'} · {formatDate(run.startedAt)}
                      </option>
                    );
                  })}
                </select>
                <p className="field-hint">
                  Only completed demo runs can be reported. {allRuns.length - completeRuns.length}{' '}
                  still simulating.
                </p>
              </div>

              <div className="field">
                <label htmlFor="report-author">Prepared by</label>
                <input
                  id="report-author"
                  value={preparedBy}
                  maxLength={60}
                  onChange={(event) => { setPreparedBy(event.target.value); }}
                />
                <p className="field-hint">Fictional demo metadata. Not verified identity.</p>
              </div>

              <label className="checkbox-field">
                <input
                  type="checkbox"
                  checked={includeReviewQueue}
                  onChange={(event) => { setIncludeReviewQueue(event.target.checked); }}
                />
                <span>
                  Include review queue notes
                  <small>Rationale and evidence notes for review and mismatch items.</small>
                </span>
              </label>

              <div className="report-controls__actions">
                <Button variant="secondary" icon="printer" onClick={printReport}>
                  Print / Save PDF
                </Button>
                <Button icon="download" onClick={downloadReport}>
                  Download HTML
                </Button>
                <Button variant="ghost" icon="copy" onClick={() => { void copySummary(); }}>
                  Copy summary
                </Button>
              </div>

              <div className="report-controls__meta">
                <span>
                  Generated {formatDate(generatedAt.toISOString())} · local only
                </span>
                <Link to={`/app/runs/${selectedRun.id}`} className="quiet-link">
                  Open {selectedRun.id}
                  <Icon name="arrow-up-right" size={13} />
                </Link>
              </div>
              <p className="form-note">
                Print opens your browser dialog — choose “Save as PDF” to export. No cloud renderer
                or upload is involved.
              </p>
            </div>
          </aside>

          <div className="report-stage">
            <article className="report-preview" id="report-paper" aria-labelledby="report-title">
              <header className="report-paper__head">
                <div className="report-brand">
                  <span className="report-logo" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                  <span>
                    <strong>RLSpect Studio</strong>
                    <small>RLS regression workbench</small>
                  </span>
                </div>
                <span className="report-demo">DEMO · SIMULATED DATA</span>
              </header>

              <div className="report-paper__title">
                <p className="eyebrow">Demo evidence report</p>
                <h2 id="report-title">RLS regression report</h2>
                <p>
                  {suite?.name ?? 'Demo suite'} · {project?.name ?? 'Demo project'} · schema{' '}
                  <span className="mono">{project?.schema ?? 'demo'}</span>
                </p>
              </div>

              <dl className="report-paper__meta">
                <div>
                  <dt>Run</dt>
                  <dd className="mono">{selectedRun.id}</dd>
                </div>
                <div>
                  <dt>Started</dt>
                  <dd>{formatDateTime(selectedRun.startedAt)}</dd>
                </div>
                <div>
                  <dt>Timing</dt>
                  <dd>Not measured in demo mode</dd>
                </div>
                <div>
                  <dt>Prepared by</dt>
                  <dd>{author}</dd>
                </div>
                <div>
                  <dt>Generated</dt>
                  <dd>{formatDateTime(generatedAt.toISOString())}</dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>Demo complete</dd>
                </div>
                <div>
                  <dt>Execution mode</dt>
                  <dd className="mono">{selectedRun.executionMode}</dd>
                </div>
              </dl>

              <p className="report-warning">
                <strong>Simulated report.</strong> {selectedRun.provenance.description} All expected
                and observed values are fictional. This is not a security certification and does not
                prove that any system is safe.
              </p>

              {summary ? (
                <section className="report-section" aria-labelledby="report-summary-heading">
                  <h3 id="report-summary-heading">Decided agreement</h3>
                  <div className="report-summary">
                    <div className="report-summary__figure">
                      <strong>
                        {summary.decided > 0 ? `${summary.agreementPct}%` : '—'}
                      </strong>
                      <span>of decided checks agree</span>
                    </div>
                    <ul className="report-summary__counts">
                      <li>
                        <b>{summary.pass}</b> agree
                      </li>
                      <li>
                        <b>{summary.review}</b> review
                      </li>
                      <li>
                        <b>{summary.fail}</b> mismatch
                      </li>
                      <li>
                        <b>{summary.notTested}</b> not tested
                      </li>
                      <li>
                        <b>{summary.privileged}</b> privileged
                      </li>
                    </ul>
                  </div>
                  <p className="report-note">
                    Agreement is pass ÷ (pass + mismatch) over decided checks. Review items stay
                    unconfirmed and are excluded, as are not-tested and privileged checks.
                  </p>
                </section>
              ) : null}

              <section className="report-section" aria-labelledby="report-results-heading">
                <h3 id="report-results-heading">Results by scenario</h3>
                <div className="table-scroll" role="region" aria-label="Scrollable table" tabIndex={0}>
                  <table className="report-table">
                    <thead>
                      <tr>
                        <th scope="col">Object</th>
                        <th scope="col">Identity</th>
                        <th scope="col">Expected</th>
                        <th scope="col">Observed</th>
                        <th scope="col">Evidence</th>
                        <th scope="col">Provenance</th>
                        <th scope="col">Outcome</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedRun.results.map((result) => {
                        const identity = IDENTITY_BY_ID[result.identityId];
                        return (
                          <tr key={result.scenarioId}>
                            <td>
                              <span className="mono">{result.table}</span>
                              <small className="report-op">{result.operation}</small>
                            </td>
                            <td>{identity?.shortLabel ?? result.identityId}</td>
                            <td>{expectedLabels[result.expected]}</td>
                            <td>{observedLabels[result.actual]}</td>
                            <td>{evidenceLabels[result.evidence]}</td>
                            <td>{observationSourceLabels[result.provenance.source]}</td>
                            <td>
                              <span className={`report-outcome report-outcome--${result.outcome}`}>
                                {outcomeLabels[result.outcome]}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              {includeReviewQueue ? (
                <section className="report-section" aria-labelledby="report-review-heading">
                  <h3 id="report-review-heading">Review queue</h3>
                  {reviewItems.length === 0 ? (
                    <p className="report-note">
                      No review or mismatch items were recorded in this simulated run.
                    </p>
                  ) : (
                    <>
                      <p className="report-note">
                        These items disagree with intent or lack evidence. They are questions for a
                        human, not vulnerability findings.
                      </p>
                      <ul className="report-review-list">
                        {reviewItems.map((result) => {
                          const identity = IDENTITY_BY_ID[result.identityId];
                          return (
                            <li key={result.scenarioId}>
                              <div className="report-review-list__head">
                                <strong>
                                  {result.table} {result.operation} ·{' '}
                                  {identity?.label ?? result.identityId}
                                </strong>
                                <span
                                  className={cx(
                                    'report-outcome',
                                    `report-outcome--${result.outcome}`,
                                  )}
                                >
                                  {outcomeLabels[result.outcome]}
                                </span>
                              </div>
                              <p>
                                <strong>Rationale:</strong> {result.rationale}
                              </p>
                              <p>
                                <strong>Evidence notes:</strong> {result.evidenceNotes}
                              </p>
                              <p className="muted small">
                                Provenance: {observationSourceLabels[result.provenance.source]} —{' '}
                                {result.provenance.description}
                              </p>
                            </li>
                          );
                        })}
                      </ul>
                    </>
                  )}
                </section>
              ) : null}

              <section className="report-section" aria-labelledby="report-limits-heading">
                <h3 id="report-limits-heading">How to read this report</h3>
                <ul className="report-limits">
                  <li>
                    Expected permission is authored by the operator; observed result is a
                    simulated demo observation. They are never conflated.
                  </li>
                  <li>
                    Every result names its provenance. All rows here are simulated; none is pgTAP
                    or database output.
                  </li>
                  <li>
                    Agreement counts only decided checks: pass ÷ (pass + mismatch). Reviews remain
                    unconfirmed and excluded.
                  </li>
                  <li>
                    Unknown observations and absent evidence remain in review. They are never
                    converted into “safe”.
                  </li>
                  <li>
                    A mismatch is a question for investigation, not proof of a vulnerability. No
                    policy is labelled vulnerable here.
                  </li>
                  <li>
                    The Supabase <span className="mono">service_role</span> bypasses RLS. It appears
                    only as privileged context and is excluded from scoring.
                  </li>
                  <li>
                    The studio has no database connection, authentication or live RLS execution.
                  </li>
                </ul>
              </section>

              <footer className="report-paper__foot">
                <span>RLSpect Studio · demo report generated locally in the browser</span>
                <span className="mono">
                  {selectedRun.id} · {formatDate(generatedAt.toISOString())}
                </span>
              </footer>
            </article>
          </div>
        </div>
      )}
    </div>
  );
}
