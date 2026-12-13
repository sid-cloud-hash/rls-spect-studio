import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import { Icon } from '../components/ui/Icon';
import { DemoTag, PrivilegedNote, StatusPill } from '../components/ui/StatusPill';
import { EmptyState } from '../components/ui/EmptyState';
import { AccessMatrix } from '../components/workspace/AccessMatrix';
import { MissingRecord } from '../components/workspace/MissingRecord';
import { OutcomeSegments } from '../components/workspace/OutcomeSegments';
import { useDemo } from '../state/DemoStore';
import { useToast } from '../state/ToastProvider';
import { IDENTITIES, IDENTITY_KINDS } from '../data/fixtures';
import {
  classifyScenario,
  evidenceLabels,
  observedLabels,
  outcomeLabels,
  summarizeResults,
  toScenarioResult,
} from '../lib/classify';
import { formatDate, formatDateTime } from '../lib/format';
import { cx } from '../lib/cx';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import type { Operation, Outcome, Scenario } from '../lib/types';

type SuiteTab = 'overview' | 'scenarios' | 'matrix';

function readTab(value: string | null): SuiteTab {
  return value === 'scenarios' || value === 'matrix' ? value : 'overview';
}

export function SuiteDetail() {
  const { suiteId = '' } = useParams();
  const navigate = useNavigate();
  const { state, startRun, toggleFlag } = useDemo();
  const { pushToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const suite = state.suites.find((item) => item.id === suiteId);
  const project = state.projects.find((item) => item.id === suite?.projectId);
  useDocumentTitle(suite?.name ?? 'Suite');

  const tab = readTab(searchParams.get('tab'));
  const cellId = searchParams.get('cell');

  const scenarios = useMemo(
    () => state.scenarios.filter((scenario) => scenario.suiteId === suiteId),
    [state.scenarios, suiteId],
  );
  const results = useMemo(
    () =>
      scenarios.map((scenario) =>
        toScenarioResult(scenario, IDENTITY_KINDS[scenario.identityId] ?? 'authenticated'),
      ),
    [scenarios],
  );
  const summary = useMemo(() => summarizeResults(results), [results]);
  const runs = useMemo(
    () =>
      state.runs
        .filter((run) => run.suiteId === suiteId)
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
    [state.runs, suiteId],
  );

  const [identityFilter, setIdentityFilter] = useState('all');
  const [operationFilter, setOperationFilter] = useState<'all' | Operation>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | Outcome>('all');

  if (!suite || !project) {
    return <MissingRecord kind="suite" backTo="/app/suites" backLabel="Back to suites" />;
  }

  const setTab = (next: SuiteTab) => {
    const params = new URLSearchParams(searchParams);
    params.set('tab', next);
    if (next !== 'matrix') params.delete('cell');
    setSearchParams(params, { replace: true });
  };

  const runSuite = () => {
    if (scenarios.length === 0) {
      pushToast('Add at least one expected access check before running this demo suite.', 'info');
      return;
    }
    const run = startRun(suite.id);
    if (run) {
      pushToast(
        `${run.id} started. Progress and outcomes are simulated locally and marked DEMO.`,
        'info',
      );
      navigate(`/app/runs/${run.id}`);
    }
  };

  const outcomeOf = (scenario: Scenario) =>
    classifyScenario({
      identityKind: IDENTITY_KINDS[scenario.identityId] ?? 'authenticated',
      expected: scenario.expected,
      actual: scenario.actual,
      evidence: scenario.evidence,
    });

  const filteredScenarios = scenarios.filter((scenario) => {
    if (identityFilter !== 'all' && scenario.identityId !== identityFilter) return false;
    if (operationFilter !== 'all' && scenario.operation !== operationFilter) return false;
    if (outcomeFilter !== 'all' && outcomeOf(scenario) !== outcomeFilter) return false;
    return true;
  });

  const latestRun = runs.at(0);

  const identityRows = IDENTITIES.map((identity) => {
    const items = scenarios.filter((scenario) => scenario.identityId === identity.id);
    const outcomes = items.map(outcomeOf);
    return {
      identity,
      total: items.length,
      pass: outcomes.filter((outcome) => outcome === 'pass').length,
      review: outcomes.filter((outcome) => outcome === 'review').length,
      fail: outcomes.filter((outcome) => outcome === 'fail').length,
      untested: outcomes.filter((outcome) => outcome === 'not-tested').length,
      privileged: outcomes.filter((outcome) => outcome === 'privileged').length,
    };
  }).filter((row) => row.total > 0);

  return (
    <div className="page">
      <div className="back-row">
        <Link className="back-link" to={`/app/suites?project=${project.id}`}>
          <Icon name="arrow-left" size={15} />
          All demo suites
        </Link>
      </div>

      <PageHeader
        eyebrow={`Demo suite · ${project.schema}`}
        title={suite.name}
        description={suite.description}
        meta={
          <>
            <DemoTag />
            <Link to={`/app/projects/${project.id}`} className="quiet-link">
              {project.name}
            </Link>
            <span>{scenarios.length} checks</span>
            <span>
              {summary.decided > 0 ? `${summary.agreementPct}% decided agreement` : 'Not run yet'}
            </span>
            <span>Created {formatDate(suite.createdAt)}</span>
            {latestRun ? (
              <Link to={`/app/runs/${latestRun.id}`} className="quiet-link mono">
                Latest {latestRun.id}
              </Link>
            ) : null}
          </>
        }
        actions={
          <>
            <Button variant="secondary" icon="play" onClick={runSuite}>
              Run demo
            </Button>
            <Link to={`/app/scenarios/new?suite=${suite.id}`} className="btn btn--primary btn--md">
              <Icon name="plus" size={17} />
              <span>New scenario</span>
            </Link>
          </>
        }
      />

      <nav className="section-tabs" aria-label="Suite sections">
        <button
          type="button"
          className={cx('section-tab', tab === 'overview' && 'is-active')}
          aria-current={tab === 'overview' ? 'page' : undefined}
          onClick={() => { setTab('overview'); }}
        >
          Overview
        </button>
        <button
          type="button"
          className={cx('section-tab', tab === 'scenarios' && 'is-active')}
          aria-current={tab === 'scenarios' ? 'page' : undefined}
          onClick={() => { setTab('scenarios'); }}
        >
          Scenarios <span className="section-tab__count">{scenarios.length}</span>
        </button>
        <button
          type="button"
          className={cx('section-tab', tab === 'matrix' && 'is-active')}
          aria-current={tab === 'matrix' ? 'page' : undefined}
          onClick={() => { setTab('matrix'); }}
        >
          Access matrix
        </button>
      </nav>

      {tab === 'overview' ? (
        <div className="suite-overview">
          <section className="panel suite-signal" aria-labelledby="suite-signal-heading">
            <div className="panel__head panel__head--split">
              <div>
                <p className="eyebrow">Simulated signal</p>
                <h2 className="panel__title" id="suite-signal-heading">
                  What this suite can say
                </h2>
              </div>
              <DemoTag label="SIMULATED" />
            </div>
            {scenarios.length === 0 ? (
              <EmptyState
                icon="plus"
                title="This suite has no checks yet"
                description="Define a table, identity, operation and expected access. Until a demo run observes it, nothing can be called safe or unsafe."
                action={
                  <Link
                    to={`/app/scenarios/new?suite=${suite.id}`}
                    className="btn btn--primary btn--md"
                  >
                    <Icon name="plus" size={17} />
                    <span>Add first scenario</span>
                  </Link>
                }
              />
            ) : (
              <>
                <div className="suite-signal__body">
                  <div className="agreement-figure">
                    <strong>{summary.decided > 0 ? summary.agreementPct : '—'}</strong>
                    <span>{summary.decided > 0 ? '% decided agreement' : 'not decided yet'}</span>
                  </div>
                  <div className="suite-signal__detail">
                    <OutcomeSegments summary={summary} />
                    <dl className="signal-stats">
                      <div>
                        <dt>Agrees</dt>
                        <dd>{summary.pass}</dd>
                      </div>
                      <div>
                        <dt>Needs review</dt>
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
                      Agreement is pass ÷ (pass + mismatch) over decided checks. Reviews stay
                      unconfirmed; not-tested and privileged identities are excluded. It is not a
                      security score.
                    </p>
                  </div>
                </div>
                <div className="suite-signal__actions">
                  <Button variant="secondary" size="sm" icon="grid" onClick={() => { setTab('matrix'); }}>
                    Inspect access matrix
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => { setTab('scenarios'); }}>
                    Review scenarios
                    <Icon name="arrow-right" size={15} />
                  </Button>
                </div>
              </>
            )}
          </section>

          <section className="panel" aria-labelledby="suite-identities-heading">
            <div className="panel__head">
              <p className="eyebrow">Coverage</p>
              <h2 className="panel__title" id="suite-identities-heading">
                By identity
              </h2>
              <p className="panel__description">
                Fixed demo identities. The service role bypasses RLS, so its checks are shown but
                never counted as agreement.
              </p>
            </div>
            {identityRows.length === 0 ? (
              <EmptyState
                compact
                icon="lock"
                title="No identity coverage yet"
                description="Add checks for anon, signed-in customers or staff to see coverage here."
              />
            ) : (
              <div className="table-scroll" role="region" aria-label="Scrollable table" tabIndex={0}>
                <table className="data">
                  <thead>
                    <tr>
                      <th scope="col">Identity</th>
                      <th scope="col">Checks</th>
                      <th scope="col">Agrees</th>
                      <th scope="col">Review</th>
                      <th scope="col">Mismatch</th>
                      <th scope="col">Untested</th>
                      <th scope="col">Privileged</th>
                    </tr>
                  </thead>
                  <tbody>
                    {identityRows.map((row) => (
                      <tr key={row.identity.id}>
                        <th scope="row">
                          <span className="table-identity">
                            <span className="avatar avatar--xs" aria-hidden="true">
                              {row.identity.monogram}
                            </span>
                            <span>
                              {row.identity.shortLabel}
                              <small className="muted">{row.identity.kind}</small>
                            </span>
                          </span>
                        </th>
                        <td className="mono">{row.total}</td>
                        <td className="mono">{row.pass}</td>
                        <td className="mono">{row.review}</td>
                        <td className="mono">{row.fail}</td>
                        <td className="mono">{row.untested}</td>
                        <td className="mono">{row.privileged || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <PrivilegedNote />
          </section>

          <div className="suite-overview__split">
            <section className="panel" aria-labelledby="suite-runs-heading">
              <div className="panel__head panel__head--split">
                <h2 className="panel__title panel__title--sm" id="suite-runs-heading">
                  Recent demo runs
                </h2>
                <Link to="/app/runs" className="btn btn--ghost btn--sm">
                  All runs
                </Link>
              </div>
              {runs.length === 0 ? (
                <EmptyState
                  compact
                  icon="activity"
                  title="No runs recorded"
                  description="A demo run generates deterministic fictional observations for this suite."
                  action={
                    <Button size="sm" variant="secondary" icon="play" onClick={runSuite}>
                      Run demo
                    </Button>
                  }
                />
              ) : (
                <ul className="run-mini-list">
                  {runs.slice(0, 3).map((run) => {
                    const runSummary = summarizeResults(run.results);
                    return (
                      <li key={run.id}>
                        <Link to={`/app/runs/${run.id}`} className="run-mini">
                          <span className="run-mini__left">
                            <span className="run-mini__id mono">{run.id}</span>
                            <span className="run-mini__time">{formatDateTime(run.startedAt)}</span>
                          </span>
                          <span className="run-mini__right">
                            <span className={`chip ${run.status === 'running' ? 'chip--accent' : ''}`}>
                              {run.status === 'running' ? 'Simulating…' : 'Complete'}
                            </span>
                            <span className="run-mini__pct mono">
                              {runSummary.decided > 0 ? `${runSummary.agreementPct}%` : '—'}
                            </span>
                            <Icon name="arrow-right" size={15} />
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <aside className="callout callout--review suite-caveat">
              <Icon name="shield" size={20} />
              <div>
                <h3>Read this before trusting a signal</h3>
                <p>
                  Unknown observations and absent evidence stay in review — never “safe”. A
                  mismatch is a question for investigation, not proof of a vulnerability. This page
                  uses fictional demo data only.
                </p>
                <Link to="/app/docs#rules" className="link-arrow">
                  How outcomes are decided
                  <Icon name="arrow-right" size={14} />
                </Link>
              </div>
            </aside>
          </div>
        </div>
      ) : null}

      {tab === 'scenarios' ? (
        <section className="panel" aria-labelledby="suite-scenarios-heading">
          <div className="panel__head panel__head--split">
            <div>
              <p className="eyebrow">Expected access</p>
              <h2 className="panel__title" id="suite-scenarios-heading">
                Scenario checks
              </h2>
              <p className="panel__description">
                Intent is written by you. Observed results come from simulated demo runs.
              </p>
            </div>
          </div>

          <div className="filter-bar" role="group" aria-label="Filter scenarios">
            <label className="filter-field">
              <span>Identity</span>
              <select
                value={identityFilter}
                onChange={(event) => { setIdentityFilter(event.target.value); }}
              >
                <option value="all">All identities</option>
                {IDENTITIES.map((identity) => (
                  <option key={identity.id} value={identity.id}>
                    {identity.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="filter-field">
              <span>Operation</span>
              <select
                value={operationFilter}
                onChange={(event) => { setOperationFilter(event.target.value as 'all' | Operation); }
                }
              >
                <option value="all">All operations</option>
                <option value="SELECT">SELECT</option>
                <option value="INSERT">INSERT</option>
                <option value="UPDATE">UPDATE</option>
                <option value="DELETE">DELETE</option>
              </select>
            </label>
            <label className="filter-field">
              <span>Outcome</span>
              <select
                value={outcomeFilter}
                onChange={(event) => { setOutcomeFilter(event.target.value as 'all' | Outcome); }
                }
              >
                <option value="all">All outcomes</option>
                <option value="pass">Agrees with intent</option>
                <option value="review">Needs review</option>
                <option value="fail">Mismatch</option>
                <option value="not-tested">Not tested</option>
                <option value="privileged">Privileged · N/A</option>
              </select>
            </label>
            <span className="filter-bar__count">
              {filteredScenarios.length} of {scenarios.length}
            </span>
            {identityFilter !== 'all' || operationFilter !== 'all' || outcomeFilter !== 'all' ? (
              <Button
                variant="quiet"
                size="sm"
                onClick={() => {
                  setIdentityFilter('all');
                  setOperationFilter('all');
                  setOutcomeFilter('all');
                }}
              >
                Clear filters
              </Button>
            ) : null}
          </div>

          {scenarios.length === 0 ? (
            <EmptyState
              icon="plus"
              title="No scenarios in this suite"
              description="Every check starts with an expected permission. Add one now — it will stay untested until a demo run."
              action={
                <Link to={`/app/scenarios/new?suite=${suite.id}`} className="btn btn--primary btn--md">
                  Add a scenario
                </Link>
              }
            />
          ) : filteredScenarios.length === 0 ? (
            <EmptyState
              icon="filter"
              title="No scenarios match these filters"
              description="Adjust the identity, operation or outcome filter to return to the full set."
              action={
                <Button
                  variant="secondary"
                  onClick={() => {
                    setIdentityFilter('all');
                    setOperationFilter('all');
                    setOutcomeFilter('all');
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          ) : (
            <div className="table-scroll table-scroll--scenarios" role="region" aria-label="Scrollable table" tabIndex={0}>
              <table className="data scenario-table">
                <caption className="sr-only">
                  Demo scenarios in {suite.name}. Expected access is user-authored; observed
                  results are simulated.
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Table</th>
                    <th scope="col">Operation</th>
                    <th scope="col">Identity</th>
                    <th scope="col">Expected</th>
                    <th scope="col">Observed</th>
                    <th scope="col">Evidence</th>
                    <th scope="col">Outcome</th>
                    <th scope="col">
                      <span className="sr-only">Review actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredScenarios.map((scenario) => {
                    const outcome = outcomeOf(scenario);
                    const identity = IDENTITIES.find((item) => item.id === scenario.identityId);
                    return (
                      <tr key={scenario.id} className={scenario.flagged ? 'is-flagged' : undefined}>
                        <th scope="row" className="mono">
                          {scenario.table}
                        </th>
                        <td>
                          <span className={`op-tag op-tag--${scenario.operation.toLowerCase()}`}>
                            {scenario.operation}
                          </span>
                        </td>
                        <td>
                          <span className="table-identity">
                            <span className="avatar avatar--xs" aria-hidden="true">
                              {identity?.monogram ?? '??'}
                            </span>
                            {identity?.shortLabel ?? scenario.identityId}
                          </span>
                        </td>
                        <td>
                          <span className={`intent-tag intent-tag--${scenario.expected}`}>
                            {scenario.expected === 'allow' ? 'Allow' : 'Deny'}
                          </span>
                        </td>
                        <td>{observedLabels[scenario.actual]}</td>
                        <td>
                          <span className={`evidence-tag evidence-tag--${scenario.evidence}`}>
                            {evidenceLabels[scenario.evidence]}
                          </span>
                        </td>
                        <td>
                          <StatusPill outcome={outcome} />
                        </td>
                        <td>
                          <span className="row-actions">
                            <button
                              type="button"
                              className={cx('icon-btn', scenario.flagged && 'is-active')}
                              aria-pressed={scenario.flagged}
                              title={
                                scenario.flagged
                                  ? 'Remove review flag'
                                  : 'Flag this check for review'
                              }
                              onClick={() => {
                                toggleFlag(scenario.id);
                                pushToast(
                                  scenario.flagged
                                    ? 'Review flag removed from this demo check.'
                                    : 'Check flagged for review. Nothing was sent to a database.',
                                  'info',
                                );
                              }}
                            >
                              <Icon name="flag" size={15} />
                              <span className="sr-only">
                                {scenario.flagged ? 'Unflag' : 'Flag'} {scenario.table}{' '}
                                {scenario.operation}
                              </span>
                            </button>
                            <Link
                              className="icon-btn"
                              to={`/app/suites/${suite.id}?tab=matrix&cell=${scenario.id}`}
                              title="Inspect in access matrix"
                            >
                              <Icon name="eye" size={15} />
                              <span className="sr-only">
                                Inspect {scenario.table} {scenario.operation} in the matrix
                              </span>
                            </Link>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="table-footnote">
            Outcome labels: {outcomeLabels.pass} · {outcomeLabels.review} · {outcomeLabels.fail} ·{' '}
            {outcomeLabels['not-tested']} · {outcomeLabels.privileged}. Hover or focus flags to
            queue a review. Demo data only.
          </p>
        </section>
      ) : null}

      {tab === 'matrix' ? (
        <section aria-labelledby="suite-matrix-heading">
          <div className="matrix-intro">
            <div>
              <p className="eyebrow">Interactive evidence</p>
              <h2 className="panel__title" id="suite-matrix-heading">
                Access matrix
              </h2>
            </div>
            <p>
              Rows are table operations, columns are fictional identities. Select any cell to read
              expected intent, simulated observation and its evidence tier.
            </p>
          </div>
          <AccessMatrix
            scenarios={scenarios}
            tables={project.tables}
            schema={project.schema}
            initialCellId={cellId}
            scopeLabel={`${project.name} · ${suite.name}`}
          />
        </section>
      ) : null}
    </div>
  );
}
