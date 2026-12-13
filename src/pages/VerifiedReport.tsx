import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { EvidenceStatusPill } from '../components/ui/EvidenceStatusPill';
import { Icon } from '../components/ui/Icon';
import { PageHeader } from '../components/ui/PageHeader';
import { DemoTag } from '../components/ui/StatusPill';
import { cx } from '../lib/cx';
import { downloadText } from '../lib/download';
import {
  assertionResultLabels,
  buildEvidenceJson,
  evidenceFormatLabels,
  executionStatusLabels,
  scenarioStatusLabels,
  targetClassLabels,
} from '../lib/evidence/engine';
import { formatBytes, formatDate, formatDateTime } from '../lib/format';
import { generateInsights, INSIGHT_DISCLAIMER, type ExecutionInsight } from '../lib/insights';
import {
  buildVerifiedReportDocument,
  evidenceJsonFileName,
  verifiedReportFileName,
} from '../lib/verifiedReport';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { useDemo } from '../state/DemoStore';
import { useToast } from '../state/ToastProvider';

export type ReportKind = 'demo' | 'verified';

export function ReportTabs({
  kind,
  onChange,
  demoCount,
  verifiedCount,
}: {
  kind: ReportKind;
  onChange: (kind: ReportKind) => void;
  demoCount: number;
  verifiedCount: number;
}) {
  return (
    <div className="report-kind" role="tablist" aria-label="Report type">
      <button
        type="button"
        role="tab"
        aria-selected={kind === 'demo'}
        className={cx('report-kind__tab', kind === 'demo' && 'is-active')}
        onClick={() => { onChange('demo'); }}
      >
        <DemoTag />
        <span className="report-kind__label">
          Demo report
          <small>{demoCount} simulated runs · fictional evidence</small>
        </span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={kind === 'verified'}
        className={cx('report-kind__tab', kind === 'verified' && 'is-active')}
        onClick={() => { onChange('verified'); }}
      >
        <span className="chip chip--plain">VERIFIED</span>
        <span className="report-kind__label">
          Verified execution report
          <small>{verifiedCount} imported artifacts · parsed evidence only</small>
        </span>
      </button>
    </div>
  );
}

/**
 * Verified execution reporting. The only input is an imported artifact;
 * invalid evidence is never offered, and there is no code path that turns a
 * demo run into a verified report.
 */
export function VerifiedReports({
  onKindChange,
  demoCount,
  verifiedCount,
}: {
  onKindChange: (kind: ReportKind) => void;
  demoCount: number;
  verifiedCount: number;
}) {
  useDocumentTitle('Verified execution reports');
  const { state } = useDemo();
  const { pushToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const reportable = state.evidence.filter((item) => item.status !== 'invalid');
  const invalidCount = state.evidence.length - reportable.length;
  const requestedId = searchParams.get('evidence');
  const evidence =
    requestedId === null ? reportable.at(0) : reportable.find((item) => item.id === requestedId);
  const requestedUnavailable = requestedId !== null && !evidence;
  const [preparedBy, setPreparedBy] = useState(state.settings.displayName || 'Local operator');
  const [generatedAt, setGeneratedAt] = useState(() => new Date());
  const [insightResult, setInsightResult] = useState<{
    evidence: NonNullable<typeof evidence>;
    value: ExecutionInsight[] | 'unavailable';
  } | null>(null);
  const insights = insightResult?.evidence === evidence ? insightResult?.value ?? null : null;

  useEffect(() => {
    if (!evidence) return;
    let cancelled = false;
    generateInsights(evidence)
      .then((value) => {
        if (!cancelled) setInsightResult({ evidence, value });
      })
      .catch(() => {
        if (!cancelled) setInsightResult({ evidence, value: 'unavailable' });
      });
    return () => {
      cancelled = true;
    };
  }, [evidence]);

  const author = preparedBy.trim() || state.settings.displayName || 'Local operator';

  const downloadReport = () => {
    if (!evidence) return;
    generateInsights(evidence)
      .then((current) => {
        const markup = buildVerifiedReportDocument({
          evidence,
          insights: current,
          preparedBy: author,
          generatedAt,
        });
        downloadText(verifiedReportFileName(evidence), markup, 'text/html;charset=utf-8');
        pushToast('Verified execution report downloaded. It contains imported evidence only.', 'success');
      })
      .catch(() => {
        pushToast('The verified report could not be generated. Nothing was downloaded.', 'error');
      });
  };

  const downloadJson = () => {
    if (!evidence) return;
    downloadText(
      evidenceJsonFileName(evidence),
      buildEvidenceJson(evidence),
      'application/json;charset=utf-8',
    );
    pushToast('Machine-readable evidence exported. Original hashes are preserved.', 'success');
  };

  const printReport = () => {
    if (!evidence) return;
    window.print();
  };

  return (
    <div className="page report-page">
      <PageHeader
        eyebrow="Verified execution reporting"
        title={
          <>
            Report what the database <em className="serif-italic">actually returned.</em>
          </>
        }
        description="Build a standalone report from one imported execution artifact. Nothing is executed here, no database is contacted, and demo runs can never be mixed in."
        meta={
          <>
            <span className="chip chip--plain">IMPORTED EVIDENCE</span>
            <span>{verifiedCount} reportable artifacts</span>
            {invalidCount > 0 ? <span>{invalidCount} invalid excluded</span> : null}
            <span>Local export only</span>
          </>
        }
      />

      <ReportTabs
        kind="verified"
        onChange={onKindChange}
        demoCount={demoCount}
        verifiedCount={verifiedCount}
      />

      <div className="callout callout--quiet">
        <Icon name="shield" size={18} />
        <p>
          A verified report describes <strong>one imported artifact</strong>. It is not a
          certification of the database, and its hashes prove file integrity only — not the honesty
          of the environment that produced the file.
        </p>
      </div>

      {!evidence ? (
        <div className="panel">
          <EmptyState
            icon="file"
            title={
              requestedUnavailable
                ? 'Requested evidence is unavailable'
                : 'No reportable execution evidence'
            }
            description={
              requestedUnavailable
                ? 'This link does not point to a reportable record in this browser. Nothing has been substituted.'
                : state.evidence.length > 0
                  ? 'Every stored record is currently invalid and cannot be turned into a verified report. Import a readable TAP or pg_prove artifact instead.'
                  : 'Import a pgTAP, pg_prove or RLSpect JSON artifact first. Generated packs are not evidence until their real output is recorded.'
            }
            action={
              requestedUnavailable && reportable.length > 0 ? (
                <Link to="/app/reports?type=verified" className="btn btn--primary btn--md">
                  <Icon name="file" size={17} />
                  <span>Choose another artifact</span>
                </Link>
              ) : (
                <Link to="/app/evidence" className="btn btn--primary btn--md">
                  <Icon name="upload" size={17} />
                  <span>Import execution evidence</span>
                </Link>
              )
            }
          />
        </div>
      ) : (
        <div className="report-layout">
          <aside className="panel report-controls" aria-labelledby="verified-controls-heading">
            <div className="panel__head">
              <p className="eyebrow">Controls</p>
              <h2 className="panel__title panel__title--sm" id="verified-controls-heading">
                Verified report settings
              </h2>
            </div>

            <div className="form-stack">
              <div className="field">
                <label htmlFor="verified-evidence">Execution evidence</label>
                <select
                  id="verified-evidence"
                  value={evidence.id}
                  onChange={(event) => {
                    const next = new URLSearchParams(searchParams);
                    next.set('evidence', event.target.value);
                    setSearchParams(next);
                    setGeneratedAt(new Date());
                  }}
                >
                  {reportable.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.id} · {item.packIdentity?.suiteName ?? 'unbound'} ·{' '}
                      {executionStatusLabels[item.status]}
                    </option>
                  ))}
                </select>
                <p className="field-hint">
                  Only parsed artifacts appear here. Invalid evidence is excluded from verified
                  reporting by design.
                </p>
              </div>

              <div className="field">
                <label htmlFor="verified-author">Prepared by</label>
                <input
                  id="verified-author"
                  value={preparedBy}
                  maxLength={60}
                  onChange={(event) => { setPreparedBy(event.target.value); }}
                />
                <p className="field-hint">
                  Local metadata only. This does not authenticate the execution.
                </p>
              </div>

              <div className="report-controls__actions">
                <Button variant="secondary" icon="printer" onClick={printReport}>
                  Print / Save PDF
                </Button>
                <Button icon="download" onClick={downloadReport}>
                  Download HTML
                </Button>
                <Button variant="ghost" icon="download" onClick={downloadJson}>
                  Evidence JSON
                </Button>
              </div>

              <div className="report-controls__meta">
                <span>Generated {formatDate(generatedAt.toISOString())} · local only</span>
                <Link to={`/app/evidence/${evidence.id}`} className="quiet-link">
                  Open {evidence.id}
                  <Icon name="arrow-up-right" size={13} />
                </Link>
              </div>
              <p className="form-note">
                The standalone HTML mirrors this preview and is safe to archive. Print opens your
                browser dialog — choose “Save as PDF”. No cloud renderer or upload is involved.
              </p>
            </div>
          </aside>

          <div className="report-stage">
            <article className="report-preview" id="report-paper" aria-labelledby="verified-report-title">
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
                <span className="report-verified">VERIFIED EXECUTION · IMPORTED ARTIFACT</span>
              </header>

              <div className="report-paper__title">
                <p className="eyebrow">Verified execution report</p>
                <h2 id="verified-report-title">RLS execution evidence</h2>
                <p>
                  {evidence.packIdentity?.suiteName ?? 'Unbound suite'} ·{' '}
                  {evidence.packIdentity?.projectName ?? 'Unbound project'} ·{' '}
                  <span className="mono">{evidence.sourceFileName}</span>
                </p>
                <div className="report-paper__status">
                  <EvidenceStatusPill status={evidence.status} full />
                </div>
              </div>

              <dl className="report-paper__meta">
                <div>
                  <dt>Execution</dt>
                  <dd className="mono">{evidence.id}</dd>
                </div>
                <div>
                  <dt>Imported</dt>
                  <dd>{formatDateTime(evidence.createdAt)}</dd>
                </div>
                <div>
                  <dt>Executed</dt>
                  <dd>{evidence.executedAt ? formatDateTime(evidence.executedAt) : 'Not recorded'}</dd>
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
                  <dt>Format</dt>
                  <dd>{evidenceFormatLabels[evidence.format]}</dd>
                </div>
                <div>
                  <dt>Plan</dt>
                  <dd>{evidence.plan === null ? 'Not declared' : `${evidence.plan} assertions`}</dd>
                </div>
                <div>
                  <dt>Scope</dt>
                  <dd>One pack · not a database certification</dd>
                </div>
              </dl>

              <p className="report-warning">
                <strong>Scope and trust.</strong> This report reflects only the imported artifact and
                its plan. A parsed pass requires a self-declared local target and the exact hash of the
                currently generated pack. Missing assertions are never treated as passes, a partial run
                is never labelled “fully passed”, and hashes prove file integrity only. The target and
                environment are self-declared and are not independently authenticated.
              </p>

              <section className="report-section" aria-labelledby="verified-summary-heading">
                <h3 id="verified-summary-heading">Result breakdown</h3>
                <div className="evidence-report-totals">
                  <div>
                    <strong>{evidence.totals.total}</strong>
                    <span>Assertions</span>
                  </div>
                  <div className="is-pass">
                    <strong>{evidence.totals.passed}</strong>
                    <span>Passed</span>
                  </div>
                  <div className={cx('is-fail', evidence.totals.failed === 0 && 'is-zero')}>
                    <strong>{evidence.totals.failed}</strong>
                    <span>Failed</span>
                  </div>
                  <div>
                    <strong>{evidence.totals.skipped}</strong>
                    <span>Skipped</span>
                  </div>
                  <div className={cx(evidence.totals.missing > 0 && 'is-fail')}>
                    <strong>{evidence.totals.missing}</strong>
                    <span>Missing</span>
                  </div>
                </div>
                <p className="report-note">
                  {evidence.status === 'passed'
                    ? 'Every planned assertion that maps to an authored check passed, with a self-declared local target and a matching test-pack hash. This still does not certify the database as a whole.'
                    : evidence.status === 'failed'
                      ? 'At least one assertion failed. Treat the covered policies as needing remediation before re-running.'
                      : 'The artifact is partial, ambiguous or self-declared out of scope. It cannot support a passing conclusion.'}
                </p>
              </section>

              <section className="report-section" aria-labelledby="verified-identity-heading">
                <h3 id="verified-identity-heading">Execution identity &amp; environment</h3>
                <dl className="report-paper__meta">
                  <div>
                    <dt>Artifact SHA-256</dt>
                    <dd className="mono evidence-hash">{evidence.artifactSha256}</dd>
                  </div>
                  <div>
                    <dt>Artifact size</dt>
                    <dd>{formatBytes(evidence.artifactBytes)}</dd>
                  </div>
                  <div>
                    <dt>Test-pack SHA-256</dt>
                    <dd className="mono evidence-hash">{evidence.testPackSha256 ?? 'Not bound'}</dd>
                  </div>
                  <div>
                    <dt>Declared pack hash</dt>
                    <dd className="mono evidence-hash">
                      {evidence.declaredPackSha256 ?? 'Not declared'}
                    </dd>
                  </div>
                  <div>
                    <dt>Pack SQL file</dt>
                    <dd className="mono">{evidence.packIdentity?.sqlFileName ?? 'Not recorded'}</dd>
                  </div>
                  <div>
                    <dt>Target class</dt>
                    <dd>{targetClassLabels[evidence.environment.targetClass]}</dd>
                  </div>
                  <div>
                    <dt>Supabase CLI</dt>
                    <dd className="mono">{evidence.environment.supabaseCliVersion ?? 'Not recorded'}</dd>
                  </div>
                  <div>
                    <dt>PostgreSQL</dt>
                    <dd className="mono">{evidence.environment.postgresVersion ?? 'Not recorded'}</dd>
                  </div>
                  <div>
                    <dt>pgTAP</dt>
                    <dd className="mono">{evidence.environment.pgtapVersion ?? 'Not recorded'}</dd>
                  </div>
                </dl>
              </section>

              {evidence.records.some((record) => record.status === 'failed') ? (
                <section className="report-section" aria-labelledby="verified-failures-heading">
                  <h3 id="verified-failures-heading">Failed checks</h3>
                  <ul className="report-failures">
                    {evidence.records
                      .filter((record) => record.status === 'failed')
                      .map((record) => {
                        const assertion = evidence.assertions.find(
                          (item) => item.scenarioId === record.scenarioId,
                        );
                        return (
                          <li key={record.scenarioId}>
                            <strong className="mono">{record.scenarioId}</strong>
                            <span>
                              {record.table} · {record.operation} · expected {record.expected}
                            </span>
                            {assertion?.have || assertion?.want ? (
                              <span className="mono report-failure-diag">
                                have: {assertion.have ?? '—'} · want: {assertion.want ?? '—'}
                              </span>
                            ) : null}
                          </li>
                        );
                      })}
                  </ul>
                </section>
              ) : null}

              <section className="report-section" aria-labelledby="verified-assertions-heading">
                <h3 id="verified-assertions-heading">Assertions</h3>
                <div className="table-scroll" role="region" aria-label="Scrollable table" tabIndex={0}>
                  <table className="data report-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Result</th>
                        <th>Description</th>
                        <th>Scenario</th>
                      </tr>
                    </thead>
                    <tbody>
                      {evidence.assertions.map((assertion, index) => (
                        <tr
                          key={`${assertion.number ?? 'n'}-${index}`}
                          className={cx(assertion.result === 'fail' && 'row--fail')}
                        >
                          <td className="mono">{assertion.number ?? '—'}</td>
                          <td>{assertionResultLabels[assertion.result]}</td>
                          <td>{assertion.description || '—'}</td>
                          <td className="mono">{assertion.scenarioId ?? 'unlisted'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="report-section" aria-labelledby="verified-scenarios-heading">
                <h3 id="verified-scenarios-heading">Scenario outcomes</h3>
                {evidence.records.length === 0 ? (
                  <p className="report-note">
                    No authored scenarios were bound when this artifact was imported, so no
                    scenario-level conclusions can be drawn.
                  </p>
                ) : (
                  <div className="table-scroll" role="region" aria-label="Scrollable table" tabIndex={0}>
                    <table className="data report-table">
                      <thead>
                        <tr>
                          <th>Scenario</th>
                          <th>Check</th>
                          <th>Expected</th>
                          <th>Evidence</th>
                        </tr>
                      </thead>
                      <tbody>
                        {evidence.records.map((record) => (
                          <tr
                            key={record.scenarioId}
                            className={cx(record.status === 'failed' && 'row--fail')}
                          >
                            <td className="mono">{record.scenarioId}</td>
                            <td>
                              {record.table} · {record.operation}
                            </td>
                            <td>{record.expected}</td>
                            <td>{scenarioStatusLabels[record.status]}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {evidence.warnings.length > 0 || evidence.errors.length > 0 ? (
                <section className="report-section" aria-labelledby="verified-notices-heading">
                  <h3 id="verified-notices-heading">Parser warnings &amp; incomplete checks</h3>
                  <ul className="report-list">
                    {evidence.errors.map((error) => (
                      <li key={error}>{error}</li>
                    ))}
                    {evidence.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </section>
              ) : null}

              <section className="report-section" aria-labelledby="verified-insights-heading">
                <h3 id="verified-insights-heading">Observations &amp; suggested remediation</h3>
                {insights === 'unavailable' ? (
                  <p className="report-note">Observations are unavailable for this record.</p>
                ) : !insights ? (
                  <p className="report-note">Preparing deterministic observations…</p>
                ) : insights.length === 0 ? (
                  <p className="report-note">No failures, gaps or unmatched assertions were detected.</p>
                ) : (
                  <ul className="report-list report-insights">
                    {insights.map((insight) => (
                      <li key={insight.id}>
                        <strong>{insight.title}</strong>
                        <span>{insight.body}</span>
                        {insight.suggestionSql ? (
                          <pre className="report-sql">{insight.suggestionSql}</pre>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="report-note">{INSIGHT_DISCLAIMER}</p>
              </section>

              <section className="report-section" aria-labelledby="verified-limits-heading">
                <h3 id="verified-limits-heading">Limitations</h3>
                <ul className="report-list">
                  <li>
                    The report covers one pack and its declared plan only. It is not a database-wide
                    certification.
                  </li>
                  <li>
                    Hashes prove file integrity after import; they do not prove authenticity of the
                    execution environment.
                  </li>
                  <li>
                    Missing, skipped, ambiguous or unparsed assertions are never converted into
                    passes.
                  </li>
                  <li>
                    Deterministic suggestions are advisory, unverified fixes and never overwrite
                    recorded results.
                  </li>
                  <li>
                    The environment values and target are self-declared by the artifact, not
                    independently authenticated. RLSpect Studio did not observe them.
                  </li>
                  <li>
                    A passing result requires a self-declared local target and the exact SHA-256 of the
                    pack generated for the selected suite. A target declaration is a claim, not proof of
                    where the tests ran.
                  </li>
                </ul>
              </section>

              <footer className="report-paper__foot">
                <span>RLSpect Studio · verified execution report generated locally</span>
                <span className="mono">
                  {evidence.id} · {formatDate(generatedAt.toISOString())}
                </span>
              </footer>
            </article>
          </div>
        </div>
      )}
    </div>
  );
}
