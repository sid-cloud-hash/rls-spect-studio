import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { EvidenceStatusPill } from '../components/ui/EvidenceStatusPill';
import { Icon } from '../components/ui/Icon';
import { PageHeader } from '../components/ui/PageHeader';
import { MissingRecord } from '../components/workspace/MissingRecord';
import { IDENTITIES } from '../data/fixtures';
import { cx } from '../lib/cx';
import { downloadText } from '../lib/download';
import { formatBytes, formatDateTime } from '../lib/format';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import {
  EVIDENCE_LIMITS,
  EvidenceRejectedError,
  assertionResultLabels,
  buildEvidenceJson,
  evidenceFormatLabels,
  executionStatusLabels,
  ingestEvidence,
  matchLabels,
  scenarioStatusLabels,
  sha256Hex,
  targetClassLabels,
} from '../lib/evidence/engine';
import { generateInsights, type ExecutionInsight } from '../lib/insights';
import { generateTestPack } from '../lib/pgtap';
import { buildVerifiedReportDocument, evidenceJsonFileName, verifiedReportFileName } from '../lib/verifiedReport';
import type { ExecutionEvidence } from '../lib/types';
import { useDemo } from '../state/DemoStore';
import { useToast } from '../state/ToastProvider';

const ACCEPT = '.tap,.txt,.log,.out,.json,.test,.prove,text/plain,application/json';

function totalsLine(evidence: ExecutionEvidence): string {
  const totals = evidence.totals;
  const parts = [`${totals.passed} passed`, `${totals.failed} failed`];
  if (totals.skipped > 0) parts.push(`${totals.skipped} skipped`);
  if (totals.missing > 0) parts.push(`${totals.missing} missing`);
  return parts.join(' · ');
}

function EvidenceTotals({ evidence }: { evidence: ExecutionEvidence }) {
  const items = [
    { key: 'total', label: 'Assertions', value: evidence.totals.total },
    { key: 'passed', label: 'Passed', value: evidence.totals.passed },
    { key: 'failed', label: 'Failed', value: evidence.totals.failed },
    { key: 'skipped', label: 'Skipped', value: evidence.totals.skipped },
    { key: 'missing', label: 'Missing scenarios', value: evidence.totals.missing },
  ];
  return (
    <div className="evidence-stats">
      {items.map((item) => (
        <div key={item.key} className={`evidence-stats__item evidence-stats__item--${item.key}`}>
          <span>{item.label}</span>
          <strong>{item.value}</strong>
        </div>
      ))}
    </div>
  );
}

export function EvidenceImport() {
  useDocumentTitle('Execution evidence');
  const { state, activeProject, setActiveProject, addEvidence } = useDemo();
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  const importedProjects = state.projects.filter(
    (project) => project.template === 'imported' && project.importedInventory,
  );
  const [projectChoice, setProjectChoice] = useState('');
  const project =
    importedProjects.find((item) => item.id === projectChoice) ??
    importedProjects.find((item) => item.id === activeProject?.id) ??
    importedProjects.at(0);

  const suites = project ? state.suites.filter((suite) => suite.projectId === project.id) : [];
  const [suiteChoice, setSuiteChoice] = useState('');
  const suite = suites.find((item) => item.id === suiteChoice) ?? suites.at(0);
  const suiteScenarios = useMemo(
    () => (suite ? state.scenarios.filter((scenario) => scenario.suiteId === suite.id) : []),
    [state.scenarios, suite],
  );

  const pack = useMemo(
    () =>
      project && suite
        ? generateTestPack({
            project,
            suite,
            identities: IDENTITIES,
            scenarios: suiteScenarios,
            scenarioIds: suiteScenarios.map((scenario) => scenario.id),
          })
        : null,
    [project, suite, suiteScenarios],
  );

  // Evidence is matched only against checks the pack actually contains; excluded
  // checks are "not in pack", never "missing", so a complete run can still pass.
  const packScenarios = useMemo(() => {
    const generated = new Set(pack?.generated.map((item) => item.scenarioId));
    return suiteScenarios.filter((scenario) => generated.has(scenario.id));
  }, [pack, suiteScenarios]);
  const notInPack = pack?.excluded.length ?? 0;

  const [packSha256, setPackSha256] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setPackSha256(null);
    const contents = pack?.sqlFile?.contents;
    if (!contents) return;
    sha256Hex(contents)
      .then((hash) => {
        if (!cancelled) setPackSha256(hash);
      })
      .catch(() => {
        if (!cancelled) setPackSha256(null);
      });
    return () => {
      cancelled = true;
    };
  }, [pack]);

  const metadataBlock = packSha256
    ? `# target: local disposable Supabase stack\n# test-pack-sha256: ${packSha256}`
    : '';

  const copyMetadata = async () => {
    if (!metadataBlock) return;
    try {
      await navigator.clipboard.writeText(metadataBlock);
      pushToast(
        'Local evidence metadata copied. Prepend it to your TAP output before importing.',
        'success',
      );
    } catch {
      pushToast(
        'Clipboard access is unavailable in this browser. Select and copy the two lines manually.',
        'error',
      );
    }
  };

  const history = [...state.evidence].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const ingest = async (file: File) => {
    if (file.size === 0) {
      setErrors([`“${file.name}” is empty. Nothing was imported.`]);
      return;
    }
    if (file.size > EVIDENCE_LIMITS.maxBytes) {
      setErrors([
        `“${file.name}” is ${formatBytes(file.size)}; the limit is ${formatBytes(
          EVIDENCE_LIMITS.maxBytes,
        )}. Nothing was read.`,
      ]);
      return;
    }
    setBusy(true);
    setErrors([]);
    try {
      const text = await file.text();
      const evidence = await ingestEvidence({
        fileName: file.name,
        text,
        pack,
        project: project ?? null,
        suite: suite ?? null,
        scenarios: packScenarios,
      });
      addEvidence(evidence);
      pushToast(
        `${file.name} recorded as ${evidence.id} · ${executionStatusLabels[evidence.status]}. Nothing was executed.`,
        evidence.status === 'invalid' ? 'error' : 'success',
      );
      navigate(`/app/evidence/${evidence.id}`);
    } catch (error) {
      setErrors([
        error instanceof EvidenceRejectedError
          ? error.message
          : 'That file could not be read as execution evidence. Nothing was imported.',
      ]);
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const onPick = (fileList: FileList | null) => {
    const file = fileList?.[0];
    if (fileList && fileList.length > 1) {
      pushToast('One artifact at a time — the first file was used, the rest were ignored.', 'info');
    }
    if (file) void ingest(file);
  };

  const onDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files.item(0);
    if (file) void ingest(file);
  };

  return (
    <div className="page evidence-page">
      <PageHeader
        eyebrow="Verified execution evidence"
        title={
          <>
            Import what <em className="serif-italic">actually ran.</em>
          </>
        }
        description="Record real pgTAP or pg_prove output next to the generated pack it came from. Files are parsed locally in this browser; nothing is executed, uploaded or sent to a database."
        meta={
          <>
            <span className="chip chip--plain">LOCAL PARSE</span>
            <span className="chip chip--muted">NO DB CONNECTION</span>
            <span className="small muted">{history.length} records stored locally</span>
          </>
        }
      />

      <div className="callout callout--quiet">
        <Icon name="shield" size={18} />
        <p>
          This page never turns generated tests into executed ones. An artifact only becomes
          <strong> imported execution evidence</strong> when its output is imported and parsed, and it
          can pass only with a self-declared local target and the exact SHA-256 of the pack currently
          generated for the selected suite. A hash shows the file was not altered afterwards — it does
          not authenticate the environment, who ran the tests, or prove a database is secure.
        </p>
      </div>

      {importedProjects.length === 0 ? (
        <div className="panel">
          <EmptyState
            icon="file"
            title="Import migration files first"
            description="Evidence is matched to authored scenarios in an imported project. Import .sql migrations, create checks in a suite, then run the generated pack locally and come back with its output."
            action={
              <Link className="btn btn--primary btn--md" to="/app/import">
                <Icon name="plus" size={17} />
                <span>Import migrations</span>
              </Link>
            }
          />
        </div>
      ) : (
        <div className="evidence-layout">
          <section className="panel evidence-import" aria-labelledby="evidence-import-heading">
            <div className="panel__head">
              <p className="eyebrow">Import</p>
              <h2 className="panel__title panel__title--sm" id="evidence-import-heading">
                Attach execution output
              </h2>
            </div>

            <div className="form-stack">
              <div className="field">
                <label htmlFor="evidence-project">Imported project</label>
                <select
                  id="evidence-project"
                  value={project?.id ?? ''}
                  onChange={(event) => {
                    setProjectChoice(event.target.value);
                    setSuiteChoice('');
                    setActiveProject(event.target.value);
                    setErrors([]);
                  }}
                >
                  {importedProjects.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </div>

              {suites.length > 0 ? (
                <div className="field">
                  <label htmlFor="evidence-suite">Test suite</label>
                  <select
                    id="evidence-suite"
                    value={suite?.id ?? ''}
                    onChange={(event) => {
                      setSuiteChoice(event.target.value);
                      setErrors([]);
                    }}
                  >
                    {suites.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                  <p className="field-hint">
                    {suiteScenarios.length} authored {suiteScenarios.length === 1 ? 'check' : 'checks'} ·
                    pack {pack?.status === 'generated' ? `${pack.assertions} assertions` : 'cannot be generated'}
                    {notInPack > 0
                      ? ` · ${notInPack} not in pack (excluded by the generator; not matched or counted as missing)`
                      : ''}
                  </p>
                </div>
              ) : (
                <div className="callout callout--review">
                  <Icon name="alert" size={18} />
                  <p>
                    This project has no suites yet. <Link to="/app/suites">Create a suite</Link> and add
                    checks so imported assertions can be matched.
                  </p>
                </div>
              )}

              {metadataBlock ? (
                <div className="evidence-binding">
                  <div className="evidence-binding__head">
                    <span className="chip chip--plain">SELF-DECLARED LOCAL</span>
                    <span className="small muted">Not independently verified</span>
                  </div>
                  <p className="field-hint">
                    A parsed pass requires this exact pack hash and a self-declared local target. The
                    hash is computed in this browser from the selected suite; copy it again if checks,
                    identities or the generator change.
                  </p>
                  <pre className="evidence-meta-lines" aria-label="Local evidence metadata">
                    {metadataBlock}
                  </pre>
                  <Button variant="secondary" size="sm" icon="copy" onClick={() => { void copyMetadata(); }}>
                    Copy local evidence metadata
                  </Button>
                </div>
              ) : null}
            </div>

            <label
              className={cx('evidence-drop', dragActive && 'is-dragging', busy && 'is-busy')}
              onDragOver={(event) => {
                event.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => { setDragActive(false); }}
              onDrop={onDrop}
            >
              <input
                ref={inputRef}
                type="file"
                accept={ACCEPT}
                className="sr-only"
                disabled={busy}
                onChange={(event) => { onPick(event.target.files); }}
              />
              <span className="evidence-drop__icon" aria-hidden="true">
                <Icon name="upload" size={22} />
              </span>
              <span className="evidence-drop__copy">
                <strong>{busy ? 'Parsing locally…' : 'Drop a TAP, pg_prove log or evidence JSON'}</strong>
                <small>
                  .tap .txt .log .out .test .prove .json · up to {formatBytes(EVIDENCE_LIMITS.maxBytes)}.
                  The file stays in this browser tab.
                </small>
              </span>
              <span className="evidence-drop__cta">Browse files</span>
            </label>

            {errors.length > 0 ? (
              <div className="form-error-summary import-errors" role="alert">
                <Icon name="alert" size={18} />
                <div>
                  <strong>Import rejected</strong>
                  <ul>
                    {errors.map((error) => (
                      <li key={error}>{error}</li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : null}

            <div className="evidence-import__note">
              <Icon name="terminal" size={15} />
              <div>
                <p>
                  <strong>How to capture evidence.</strong> With the project and suite selected, copy
                  the two metadata lines above. Run the generated pack against a disposable local
                  stack (<span className="mono">supabase test db --debug &gt; run.tap</span> or a{' '}
                  <span className="mono">psql</span> TAP run), prepend the copied lines to that output,
                  then import the file here.
                </p>
                <p>
                  The target is <strong>self-declared local</strong>; the studio does not independently
                  verify it. The artifact SHA-256 is calculated from the exact imported bytes — do not
                  insert a hash into the file itself.
                </p>
              </div>
            </div>
          </section>

          <section className="panel evidence-history" aria-labelledby="evidence-history-heading">
            <div className="panel__head evidence-history__head">
              <div>
                <p className="eyebrow">Local history</p>
                <h2 className="panel__title panel__title--sm" id="evidence-history-heading">
                  Recorded executions
                </h2>
              </div>
              <span className="chip chip--plain">{history.length}</span>
            </div>

            {history.length === 0 ? (
              <EmptyState
                compact
                icon="file"
                title="No execution evidence yet"
                description="Import one output file to record its assertions, environment and hash. Generated packs stay labelled unexecuted until then."
              />
            ) : (
              <div className="table-wrap">
                <table className="data evidence-table">
                  <thead>
                    <tr>
                      <th>Execution</th>
                      <th>Status</th>
                      <th>Source</th>
                      <th>Pack</th>
                      <th>Assertions</th>
                      <th aria-label="Open" />
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <Link className="mono cell-strong" to={`/app/evidence/${item.id}`}>
                            {item.id}
                          </Link>
                          <br />
                          <span className="cell-muted small">{formatDateTime(item.createdAt)}</span>
                        </td>
                        <td>
                          <EvidenceStatusPill status={item.status} />
                        </td>
                        <td>
                          <span className="cell-strong">{item.sourceFileName}</span>
                          <br />
                          <span className="cell-muted small">
                            {evidenceFormatLabels[item.format]} · {formatBytes(item.artifactBytes)}
                          </span>
                        </td>
                        <td className="small">
                          {item.packIdentity ? (
                            <>
                              <span className="cell-strong">{item.packIdentity.suiteName}</span>
                              <br />
                              <span className="cell-muted">{item.packIdentity.projectName}</span>
                            </>
                          ) : (
                            <span className="cell-muted">Unbound</span>
                          )}
                        </td>
                        <td className="small">{totalsLine(item)}</td>
                        <td>
                          <Link
                            className="quiet-link"
                            to={`/app/evidence/${item.id}`}
                            aria-label={`Open ${item.id}`}
                          >
                            <Icon name="arrow-right" size={15} />
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function HashCheck({ evidence }: { evidence: ExecutionEvidence }) {
  const { state } = useDemo();
  const [result, setResult] = useState<'checking' | 'match' | 'mismatch' | 'unavailable'>('checking');

  const project = state.projects.find((item) => item.id === evidence.packIdentity?.projectId) ?? null;
  const suite = state.suites.find((item) => item.id === evidence.packIdentity?.suiteId) ?? null;
  const scenarios = useMemo(
    () => (suite ? state.scenarios.filter((scenario) => scenario.suiteId === suite.id) : []),
    [state.scenarios, suite],
  );

  useEffect(() => {
    let cancelled = false;
    if (!project || !suite || !evidence.testPackSha256) {
      setResult('unavailable');
      return;
    }
    const pack = generateTestPack({
      project,
      suite,
      identities: IDENTITIES,
      scenarios,
      scenarioIds: scenarios.map((scenario) => scenario.id),
    });
    if (!pack.sqlFile) {
      setResult('unavailable');
      return;
    }
    sha256Hex(pack.sqlFile.contents)
      .then((hash) => {
        if (!cancelled) setResult(hash === evidence.testPackSha256 ? 'match' : 'mismatch');
      })
      .catch(() => {
        if (!cancelled) setResult('unavailable');
      });
    return () => {
      cancelled = true;
    };
  }, [project, suite, scenarios, evidence.testPackSha256]);

  if (result === 'unavailable') {
    return (
      <div className="evidence-hash-note">
        <Icon name="info" size={15} />
        <span>
          The current pack cannot be recomputed here, so its hash was not re-checked against this
          record.
        </span>
      </div>
    );
  }
  return (
    <div className={cx('evidence-hash-note', result === 'mismatch' && 'is-warning')}>
      <Icon name={result === 'mismatch' ? 'alert' : 'check'} size={15} />
      <span>
        {result === 'checking'
          ? 'Recomputing the current pack hash…'
          : result === 'match'
            ? 'The current local pack still hashes to the recorded pack. The pack content has not changed since import.'
            : 'The current local pack no longer matches the recorded pack hash. Checks, identities or the generator may have changed — treat this record as historical.'}
      </span>
    </div>
  );
}

export function EvidenceDetail() {
  const { evidenceId } = useParams();
  const { state, removeEvidence } = useDemo();
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const evidence = state.evidence.find((item) => item.id === evidenceId);
  const [insights, setInsights] = useState<ExecutionInsight[] | 'unavailable' | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  useDocumentTitle(evidence ? `${evidence.id} · Evidence` : 'Evidence record');

  useEffect(() => {
    let cancelled = false;
    setInsights(null);
    if (!evidence) return;
    generateInsights(evidence)
      .then((next) => {
        if (!cancelled) setInsights(next);
      })
      .catch(() => {
        if (!cancelled) setInsights('unavailable');
      });
    return () => {
      cancelled = true;
    };
  }, [evidence]);

  if (!evidence) {
    return <MissingRecord kind="execution record" backTo="/app/evidence" backLabel="Back to evidence" />;
  }

  const preparedBy = state.settings.displayName || 'Local operator';
  const failures = evidence.records.filter((record) => record.status === 'failed');
  const missing = evidence.records.filter((record) => record.status === 'missing');
  const ambiguous = evidence.records.filter((record) => record.match === 'ambiguous');
  const unmatched = evidence.assertions.filter((assertion) => assertion.match !== 'matched');

  const downloadJson = () => {
    downloadText(
      evidenceJsonFileName(evidence),
      buildEvidenceJson(evidence),
      'application/json;charset=utf-8',
    );
    pushToast('Evidence JSON downloaded. It re-embeds the original artifact for re-verification.', 'success');
  };

  const downloadReport = () => {
    if (evidence.status === 'invalid') {
      pushToast('Invalid evidence cannot produce a verified execution report.', 'error');
      return;
    }
    generateInsights(evidence)
      .then((current) => {
        const markup = buildVerifiedReportDocument({
          evidence,
          insights: current,
          preparedBy,
          generatedAt: new Date(),
        });
        downloadText(verifiedReportFileName(evidence), markup, 'text/html;charset=utf-8');
        pushToast('Standalone verified execution report downloaded.', 'success');
      })
      .catch(() => {
        pushToast('The verified report could not be generated. Nothing was downloaded.', 'error');
      });
  };

  const remove = () => {
    removeEvidence(evidence.id);
    pushToast(`${evidence.id} removed from this browser’s evidence history.`, 'info');
    navigate('/app/evidence');
  };

  return (
    <div className="page evidence-page">
      <PageHeader
        eyebrow="Execution evidence"
        title={
          <>
            {evidence.id} <em className="serif-italic">on record.</em>
          </>
        }
        description="One imported artifact, matched against authored scenarios. Nothing on this page was executed by RLSpect Studio."
        meta={
          <>
            <EvidenceStatusPill status={evidence.status} full />
            <span className="chip chip--plain">{evidenceFormatLabels[evidence.format]}</span>
            <span className="small muted">Imported {formatDateTime(evidence.createdAt)}</span>
          </>
        }
        actions={
          <>
            <Button variant="secondary" icon="download" onClick={downloadJson}>
              Evidence JSON
            </Button>
            <Button
              icon="download"
              onClick={downloadReport}
              disabled={evidence.status === 'invalid'}
            >
              Verified report
            </Button>
          </>
        }
      />

      <div className="evidence-banner">
        <div className="evidence-banner__copy">
          <h2>{executionStatusLabels[evidence.status]}</h2>
          <p>
            {evidence.totals.passed} of {evidence.totals.total} assertions passed ·{' '}
            {evidence.totals.failed} failed · {evidence.totals.skipped} skipped ·{' '}
            {evidence.totals.missing} authored scenarios without a matching assertion.
          </p>
          <p className="evidence-banner__scope">
            Scope: one test pack for {evidence.packIdentity?.suiteName ?? 'an unbound suite'}. A parsed
            pass requires a self-declared local target and the exact matching pack hash. This does not
            certify the whole database, other tables, or policies outside the pack.
          </p>
        </div>
        <EvidenceTotals evidence={evidence} />
      </div>

      {ambiguous.length > 0 ? (
        <div className="callout callout--review">
          <Icon name="eye" size={18} />
          <p>
            <strong>Manual review required.</strong> {ambiguous.length}{' '}
            {ambiguous.length === 1 ? 'scenario has' : 'scenarios have'} more than one assertion
            claiming the same identifier. This studio does not guess which one counts; the execution
            is treated as incomplete until a human resolves it.
          </p>
        </div>
      ) : null}

      {failures.length > 0 ? (
        <div className="callout callout--review evidence-failure-banner">
          <Icon name="alert" size={18} />
          <p>
            <strong>{failures.length} failed {failures.length === 1 ? 'assertion' : 'assertions'}.</strong>{' '}
            Failed checks never contribute to a passing result. Review the policy and the diagnostic{' '}
            <span className="mono">have</span>/<span className="mono">want</span> values below.
          </p>
        </div>
      ) : null}

      <div className="evidence-detail-grid">
        <section className="panel" aria-labelledby="evidence-identity-heading">
          <div className="panel__head">
            <p className="eyebrow">Integrity</p>
            <h2 className="panel__title panel__title--sm" id="evidence-identity-heading">
              Execution identity
            </h2>
          </div>
          <dl className="evidence-meta">
            <div>
              <dt>Execution ID</dt>
              <dd className="mono">{evidence.id}</dd>
            </div>
            <div>
              <dt>Source file</dt>
              <dd className="mono">{evidence.sourceFileName}</dd>
            </div>
            <div>
              <dt>Format</dt>
              <dd>{evidenceFormatLabels[evidence.format]}</dd>
            </div>
            <div>
              <dt>Artifact SHA-256 (recomputed)</dt>
              <dd className="mono evidence-hash">{evidence.artifactSha256}</dd>
            </div>
            <div>
              <dt>Artifact size</dt>
              <dd>{formatBytes(evidence.artifactBytes)}</dd>
            </div>
            <div>
              <dt>Test-pack SHA-256</dt>
              <dd className="mono evidence-hash">
                {evidence.testPackSha256 ?? 'Not available (no local pack was bound)'}
              </dd>
            </div>
            <div>
              <dt>Declared pack SHA-256</dt>
              <dd className="mono evidence-hash">
                {evidence.declaredPackSha256 ?? 'Not declared in the artifact'}
              </dd>
            </div>
            <div>
              <dt>Plan</dt>
              <dd>{evidence.plan === null ? 'Not declared' : `${evidence.plan} planned assertions`}</dd>
            </div>
            <div>
              <dt>Raw artifact retained</dt>
              <dd>{evidence.rawTap ? 'Yes — re-hashable in the JSON export' : 'No — excerpt only'}</dd>
            </div>
          </dl>
          <HashCheck evidence={evidence} />
          <p className="evidence-limits">
            The artifact hash was recomputed from the exact imported bytes. A hash proves file
            integrity only. It does not prove who ran the tests, on which machine, against which
            database, or that the environment was honest.
          </p>
        </section>

        <section className="panel" aria-labelledby="evidence-env-heading">
          <div className="panel__head">
            <p className="eyebrow">Self-declared · not authenticated</p>
            <h2 className="panel__title panel__title--sm" id="evidence-env-heading">
              Environment
            </h2>
          </div>
          <dl className="evidence-meta">
            <div>
              <dt>Executed at</dt>
              <dd>{evidence.executedAt ? formatDateTime(evidence.executedAt) : 'Not recorded'}</dd>
            </div>
            <div>
              <dt>Imported at</dt>
              <dd>{formatDateTime(evidence.createdAt)}</dd>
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
            <div>
              <dt>Project</dt>
              <dd>{evidence.packIdentity?.projectName ?? 'Unbound'}</dd>
            </div>
            <div>
              <dt>Suite</dt>
              <dd>{evidence.packIdentity?.suiteName ?? 'Unbound'}</dd>
            </div>
            <div>
              <dt>Pack SQL file</dt>
              <dd className="mono">{evidence.packIdentity?.sqlFileName ?? 'Not recorded'}</dd>
            </div>
          </dl>
          {evidence.environment.targetClass === 'self-declared-local' ? (
            <div className="evidence-hash-note">
              <Icon name="info" size={15} />
              <span>
                Self-declared local target. Environment not independently authenticated.
              </span>
            </div>
          ) : (
            <div className="evidence-hash-note is-warning">
              <Icon name="alert" size={15} />
              <span>
                {evidence.environment.targetClass === 'self-declared-hosted'
                  ? 'The artifact self-declares a hosted target. Hosted evidence is never accepted as a parsed pass.'
                  : 'The artifact does not declare a target. Evidence without a self-declared local target stays incomplete.'}{' '}
                This studio cannot verify the environment.
              </span>
            </div>
          )}
        </section>
      </div>

      {evidence.warnings.length > 0 || evidence.errors.length > 0 ? (
        <section className="panel evidence-notices" aria-labelledby="evidence-notices-heading">
          <div className="panel__head">
            <p className="eyebrow">Parser notes</p>
            <h2 className="panel__title panel__title--sm" id="evidence-notices-heading">
              Warnings &amp; errors
            </h2>
          </div>
          {evidence.errors.length > 0 ? (
            <ul className="evidence-notice-list evidence-notice-list--error">
              {evidence.errors.map((error) => (
                <li key={error}>
                  <Icon name="x" size={14} />
                  <span>{error}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {evidence.warnings.length > 0 ? (
            <ul className="evidence-notice-list">
              {evidence.warnings.map((warning) => (
                <li key={warning}>
                  <Icon name="alert" size={14} />
                  <span>{warning}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      <section className="panel" aria-labelledby="evidence-scenarios-heading">
        <div className="panel__head">
          <p className="eyebrow">Matching</p>
          <h2 className="panel__title panel__title--sm" id="evidence-scenarios-heading">
            Scenario evidence
          </h2>
        </div>
        {evidence.records.length === 0 ? (
          <EmptyState
            compact
            icon="layers"
            title="No authored scenarios were bound"
            description="The artifact was parsed, but no local suite was available to match its assertions against. Import it with a suite selected to attach scenario-level evidence."
          />
        ) : (
          <div className="table-wrap">
            <table className="data evidence-table">
              <thead>
                <tr>
                  <th>Scenario</th>
                  <th>Table · operation</th>
                  <th>Identity</th>
                  <th>Expected</th>
                  <th>Assertion</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {evidence.records.map((record) => (
                  <tr key={record.scenarioId} className={cx(record.status === 'failed' && 'row--fail')}>
                    <td className="mono cell-strong">{record.scenarioId}</td>
                    <td>
                      <span className="mono">{record.table}</span>
                      <br />
                      <span className="cell-muted small">{record.operation}</span>
                    </td>
                    <td className="mono small">{record.identityId}</td>
                    <td className="small">{record.expected}</td>
                    <td className="small">
                      {record.assertionNumber === null ? '—' : `#${record.assertionNumber}`}
                      <br />
                      <span className="cell-muted">{matchLabels[record.match]}</span>
                    </td>
                    <td>
                      <span className={cx('evidence-result', `evidence-result--${record.status}`)}>
                        {scenarioStatusLabels[record.status]}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {missing.length > 0 ? (
          <p className="table-footnote">
            <Icon name="alert" size={14} />
            {missing.length} authored {missing.length === 1 ? 'check has' : 'checks have'} no matching
            assertion in this artifact. Missing evidence is never treated as a pass.
          </p>
        ) : null}
      </section>

      <section className="panel" aria-labelledby="evidence-assertions-heading">
        <div className="panel__head">
          <p className="eyebrow">Parsed artifact</p>
          <h2 className="panel__title panel__title--sm" id="evidence-assertions-heading">
            Assertions
          </h2>
        </div>
        {evidence.assertions.length === 0 ? (
          <EmptyState
            compact
            icon="terminal"
            title="No individual assertions were parsed"
            description="The artifact did not contain recognizable TAP assertions. Only a pg_prove-style summary may have been present, which cannot be attributed to scenarios."
          />
        ) : (
          <div className="table-wrap">
            <table className="data evidence-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Result</th>
                  <th>Description</th>
                  <th>Scenario</th>
                  <th>Match</th>
                  <th>Diagnostics</th>
                </tr>
              </thead>
              <tbody>
                {evidence.assertions.map((assertion, index) => (
                  <tr
                    key={`${assertion.number ?? 'n'}-${index}`}
                    className={cx(assertion.result === 'fail' && 'row--fail')}
                  >
                    <td className="mono">{assertion.number ?? '—'}</td>
                    <td>
                      <span className={cx('evidence-result', `evidence-result--${assertion.result}`)}>
                        {assertionResultLabels[assertion.result]}
                      </span>
                    </td>
                    <td className="small evidence-assert-desc">{assertion.description || '—'}</td>
                    <td className="mono small">{assertion.scenarioId ?? '—'}</td>
                    <td className="small">{matchLabels[assertion.match]}</td>
                    <td className="small mono">
                      {assertion.have ? <>have: {assertion.have}<br /></> : null}
                      {assertion.want ? <>want: {assertion.want}</> : null}
                      {assertion.directive ? <>#{assertion.directive}</> : null}
                      {!assertion.have && !assertion.want && !assertion.directive ? '—' : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {unmatched.length > 0 ? (
          <p className="table-footnote">
            <Icon name="info" size={14} />
            {unmatched.length} assertions could not be tied to an authored scenario. They are kept
            visible but never counted as authored passes.
          </p>
        ) : null}
      </section>

      <section className="panel" aria-labelledby="evidence-insights-heading">
        <div className="panel__head">
          <p className="eyebrow">Deterministic review</p>
          <h2 className="panel__title panel__title--sm" id="evidence-insights-heading">
            Observations &amp; suggested fixes
          </h2>
        </div>
        <div className="evidence-insight-disclaimer">
          <Icon name="info" size={15} />
          <span>
            Generated locally from the recorded assertions. Suggestions are not verified fixes and are
            never written back over results. A future AI provider can plug into the same interface;
            this build uses deterministic rules only.
          </span>
        </div>
        {insights === 'unavailable' ? (
          <p className="small muted">Observations are unavailable for this record.</p>
        ) : !insights ? (
          <p className="small muted">Preparing deterministic notes…</p>
        ) : insights.length === 0 ? (
          <EmptyState
            compact
            icon="spark"
            title="Nothing to flag"
            description="No failures, missing checks or environment gaps were detected in this artifact."
          />
        ) : (
          <ul className="evidence-insights">
            {insights.map((insight) => (
              <li key={insight.id} className={cx('evidence-insight', `evidence-insight--${insight.severity}`)}>
                <div className="evidence-insight__head">
                  <span className="chip chip--plain">{insight.kind.replace('-', ' ')}</span>
                  <span className="small muted">confidence {insight.confidence}</span>
                </div>
                <h3>{insight.title}</h3>
                <p>{insight.body}</p>
                {insight.suggestionSql ? (
                  <>
                    <pre className="evidence-sql">{insight.suggestionSql}</pre>
                    <p className="evidence-insight__note">{insight.disclaimer}</p>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="evidence-records-bar">
        <Link className="quiet-link" to="/app/evidence">
          <Icon name="arrow-left" size={14} />
          All evidence records
        </Link>
        <div className="evidence-records-bar__actions">
          {evidence.status !== 'invalid' ? (
            <Link className="quiet-link" to={`/app/reports?type=verified&evidence=${encodeURIComponent(evidence.id)}`}>
              Open verified report
              <Icon name="arrow-up-right" size={13} />
            </Link>
          ) : null}
          {confirmRemove ? (
            <>
              <Button variant="danger" size="sm" icon="x" onClick={remove}>
                Remove record
              </Button>
              <Button variant="quiet" size="sm" onClick={() => { setConfirmRemove(false); }}>
                Cancel
              </Button>
            </>
          ) : (
            <Button variant="quiet" size="sm" onClick={() => { setConfirmRemove(true); }}>
              Remove from history
            </Button>
          )}
        </div>
      </section>
      <p className="evidence-records-note">
        Removing a record only clears it from this browser’s local storage. It never contacts a
        database and does not undo any real execution. <span className="chip chip--plain">LOCAL ONLY</span>
      </p>
    </div>
  );
}
