import { Link } from 'react-router-dom';
import { IDENTITY_BY_ID, IDENTITY_KINDS, IDENTITIES } from '../data/fixtures';
import {
  classifyScenario,
  evidenceLabels,
  summarizeResults,
  toScenarioResult,
} from '../lib/classify';
import { formatDateTime } from '../lib/format';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import type { Outcome, Scenario } from '../lib/types';
import { useDemo } from '../state/DemoStore';
import { EmptyState } from '../components/ui/EmptyState';
import { Icon } from '../components/ui/Icon';
import { PageHeader } from '../components/ui/PageHeader';
import { DemoTag, PrivilegedNote, StatusPill } from '../components/ui/StatusPill';

function outcomeOf(scenario: Scenario): Outcome {
  return classifyScenario({
    identityKind: IDENTITY_KINDS[scenario.identityId] ?? 'authenticated',
    expected: scenario.expected,
    actual: scenario.actual,
    evidence: scenario.evidence,
  });
}

function priority(outcome: Outcome): number {
  if (outcome === 'fail') return 0;
  if (outcome === 'review') return 1;
  if (outcome === 'not-tested') return 2;
  return 3;
}

export default function Overview() {
  useDocumentTitle('Overview');
  const { state, activeProject } = useDemo();

  const project = activeProject ?? state.projects.at(0);
  const projectScenarios = state.scenarios.filter(
    (scenario) => scenario.projectId === project?.id,
  );
  const suites = state.suites.filter((suite) => suite.projectId === project?.id);
  const runs = state.runs
    .filter((run) => run.projectId === project?.id)
    .sort((a, b) => new Date(b.startedAt).valueOf() - new Date(a.startedAt).valueOf());

  const classification = projectScenarios.map((scenario) => ({
    scenario,
    outcome: outcomeOf(scenario),
  }));
  const summary = summarizeResults(
    projectScenarios.map((scenario) =>
      toScenarioResult(scenario, IDENTITY_KINDS[scenario.identityId] ?? 'authenticated'),
    ),
  );

  const attention = classification
    .filter(({ outcome }) => outcome === 'review' || outcome === 'fail' || outcome === 'not-tested')
    .sort((a, b) => {
      if (a.scenario.flagged !== b.scenario.flagged) return a.scenario.flagged ? -1 : 1;
      return priority(a.outcome) - priority(b.outcome);
    });

  const firstName = (state.settings.displayName || 'there').split(' ')[0];
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const latestRun = runs.at(0);

  const ring = 2 * Math.PI * 52;
  const ringOffset = ring * (1 - summary.agreementPct / 100);

  return (
    <div className="page overview-page">
      <PageHeader
        eyebrow="Demo workspace · access surface"
        title={
          <>
            {greeting}, {firstName}.<br />
            <em className="serif">The access surface, at a glance.</em>
          </>
        }
        description="A calm read on what the team expects, what the local fixtures observed, and which checks still deserve a human decision. No production database is connected."
        meta={
          <>
            <span className="meta-item">
              <Icon name="database" size={14} />
              {project?.name ?? 'No project'} · <span className="mono">{project?.schema}</span>
            </span>
            <span className="meta-item">
              <DemoTag /> Local fixtures
            </span>
            {latestRun ? (
              <span className="meta-item">
                <Icon name="clock" size={14} />
                Last run {formatDateTime(latestRun.startedAt)}
              </span>
            ) : null}
          </>
        }
        actions={
          <>
            <Link className="btn btn--secondary btn--md" to="/app/matrix">
              <Icon name="grid" size={16} />
              Open matrix
            </Link>
            <Link className="btn btn--secondary btn--md" to="/app/scenarios/new">
              <Icon name="plus" size={16} />
              New scenario
            </Link>
            <Link className="btn btn--primary btn--md" to="/app/import">
              <Icon name="upload" size={16} />
              Check your migrations
            </Link>
          </>
        }
      />

      {projectScenarios.length === 0 ? (
        <section className="panel overview-coverage overview-coverage--empty">
          <EmptyState
            icon="activity"
            title="This project has no checks yet"
            description="Start with one table, one identity and one expected permission. The overview fills itself from local demo checks — nothing is queried."
            action={
              <Link
                className="btn btn--primary btn--md"
                to={`/app/scenarios/new?suite=${suites[0]?.id ?? ''}`}
              >
                Compose the first scenario
                <Icon name="arrow-right" size={15} />
              </Link>
            }
          />
        </section>
      ) : (
        <section className="panel overview-coverage">
          <div className="overview-coverage__head">
            <div>
              <span className="eyebrow">Test agreement · demo</span>
              <h2 className="serif">The current reading.</h2>
            </div>
            <span className="demo-inline">
              <DemoTag /> Simulated evidence
            </span>
          </div>

          <div className="overview-coverage__main">
            <div className="agreement-block">
              <div className="agreement-ring" aria-hidden="true">
                <svg viewBox="0 0 120 120">
                  <circle className="agreement-ring__track" cx="60" cy="60" r="52" />
                  <circle
                    className="agreement-ring__value"
                    cx="60"
                    cy="60"
                    r="52"
                    strokeDasharray={ring}
                    strokeDashoffset={ringOffset}
                  />
                </svg>
                <div className="agreement-ring__label">
                  <strong>{summary.decided > 0 ? `${summary.agreementPct}%` : '—'}</strong>
                  <span>agree</span>
                </div>
              </div>
              <div className="agreement-block__copy">
                <h3>
                  {summary.pass} of {summary.decided} decided checks agree with recorded intent.
                </h3>
                <p>
                  Agreement is pass ÷ (pass + mismatch). {summary.review} checks remain in review
                  and are excluded; not-tested and privileged rows never count. This is simulated
                  signal, not certification.
                </p>
                <Link className="link-arrow" to="/app/matrix">
                  Interrogate the matrix
                  <Icon name="arrow-right" size={14} />
                </Link>
              </div>
            </div>

            <div className="suite-coverage">
              <div className="suite-coverage__head">
                <span className="mono">Coverage by suite</span>
                <Link to="/app/suites">All suites</Link>
              </div>
              {suites.length === 0 ? (
                <p className="small text-faint">No demo suites in this project yet.</p>
              ) : (
                suites.map((suite) => {
                  const scoped = classification.filter(
                    ({ scenario }) => scenario.suiteId === suite.id,
                  );
                  const pass = scoped.filter(({ outcome }) => outcome === 'pass').length;
                  const review = scoped.filter(({ outcome }) => outcome === 'review').length;
                  const fail = scoped.filter(({ outcome }) => outcome === 'fail').length;
                  const untested = scoped.filter(
                    ({ outcome }) => outcome === 'not-tested' || outcome === 'privileged',
                  ).length;
                  const tested = Math.max(1, scoped.length - untested);
                  return (
                    <Link className="suite-coverage__row" to={`/app/suites/${suite.id}`} key={suite.id}>
                      <div className="suite-coverage__row-head">
                        <span>{suite.name}</span>
                        <span className="mono">
                          {pass}/{tested} agree
                        </span>
                      </div>
                      <div className="suite-coverage__bar">
                        <span
                          className="suite-coverage__bar-pass"
                          style={{ width: `${(pass / tested) * 100}%` }}
                        />
                        <span
                          className="suite-coverage__bar-review"
                          style={{ width: `${(review / tested) * 100}%` }}
                        />
                        <span
                          className="suite-coverage__bar-fail"
                          style={{ width: `${(fail / tested) * 100}%` }}
                        />
                      </div>
                      <span className="suite-coverage__meta small">
                        {scoped.length} checks ·{' '}
                        {untested > 0 ? `${untested} excluded or untested` : 'all observed'}
                      </span>
                    </Link>
                  );
                })
              )}
              <PrivilegedNote />
            </div>
          </div>

          <div className="overview-stats">
            <div>
              <span>Checks mapped</span>
              <strong>{summary.total}</strong>
            </div>
            <div>
              <span>Agree</span>
              <strong className="stat-pass">{summary.pass}</strong>
            </div>
            <div>
              <span>Needs review</span>
              <strong className="stat-review">{summary.review}</strong>
            </div>
            <div>
              <span>Mismatch</span>
              <strong className="stat-fail">{summary.fail}</strong>
            </div>
            <div>
              <span>Not tested</span>
              <strong>{summary.notTested}</strong>
            </div>
            <div>
              <span>Privileged · excluded</span>
              <strong className="stat-privileged">{summary.privileged}</strong>
            </div>
          </div>
        </section>
      )}

      <div className="overview-grid">
        <section className="panel overview-runs">
          <div className="section-bar">
            <div>
              <span className="eyebrow">Trace history</span>
              <h2>Recent demo runs</h2>
            </div>
            <Link className="link-arrow" to="/app/runs">
              All runs <Icon name="arrow-right" size={14} />
            </Link>
          </div>

          {runs.length === 0 ? (
            <EmptyState
              compact
              icon="terminal"
              title="No runs yet"
              description="Run one of the demo suites to create a simulated trace. Results and progress stay local."
              action={
                <Link className="btn btn--secondary btn--sm" to="/app/suites">
                  Choose a suite
                </Link>
              }
            />
          ) : (
            <div className="run-list">
              {runs.slice(0, 3).map((run) => {
                const suite = state.suites.find((item) => item.id === run.suiteId);
                const runSummary = summarizeResults(run.results);
                return (
                  <Link className="run-row" to={`/app/runs/${run.id}`} key={run.id}>
                    <div className="run-row__id">
                      <span className="mono">{run.id}</span>
                      <span className={`run-row__status run-row__status--${run.status}`}>
                        <i aria-hidden="true" />
                        {run.status === 'running' ? 'Simulating' : 'Complete'}
                      </span>
                    </div>
                    <div className="run-row__suite">
                      <strong>{suite?.name ?? 'Unknown suite'}</strong>
                      <span className="small">{formatDateTime(run.startedAt)}</span>
                    </div>
                    <div className="run-row__segments" aria-hidden="true">
                      <span className="seg-pass" style={{ flex: runSummary.pass }} />
                      <span className="seg-review" style={{ flex: runSummary.review }} />
                      <span className="seg-fail" style={{ flex: runSummary.fail }} />
                      <span className="seg-untested" style={{ flex: runSummary.notTested + runSummary.privileged }} />
                    </div>
                    <span className="run-row__agreement mono">
                      {runSummary.decided > 0 ? `${runSummary.agreementPct}%` : '—'}
                    </span>
                    <Icon name="arrow-right" size={15} />
                  </Link>
                );
              })}
            </div>
          )}
          <div className="panel-note">
            <Icon name="info" size={13} />
            Demo runs are deterministic fixtures, not a live Supabase trace. Every run is marked
            DEMO.
          </div>
        </section>

        <section className="panel overview-review">
          <div className="section-bar">
            <div>
              <span className="eyebrow">Human queue</span>
              <h2>Needs a decision</h2>
            </div>
            <span className="queue-count mono">{attention.length}</span>
          </div>

          {attention.length === 0 ? (
            <EmptyState
              compact
              icon="check"
              title="Nothing is waiting"
              description="Every defined check has enough evidence to agree with its expectation. Unknown checks would appear here."
            />
          ) : (
            <div className="review-list">
              {attention.slice(0, 4).map(({ scenario, outcome }) => (
                <Link
                  className="review-row"
                  key={scenario.id}
                  to={`/app/matrix?suite=${scenario.suiteId}&cell=${scenario.id}`}
                >
                  <div className="review-row__top">
                    <span className="mono">
                      {scenario.table} · {scenario.operation}
                    </span>
                    <StatusPill outcome={outcome} />
                  </div>
                  <strong>{IDENTITY_BY_ID[scenario.identityId]?.label}</strong>
                  <p>
                    {outcome === 'fail'
                      ? 'Observation contradicts intent with strong evidence. A human owns the next step.'
                      : outcome === 'review'
                        ? `Evidence is ${evidenceLabels[scenario.evidence].toLowerCase()}. The result cannot be called yet.`
                        : 'No simulated observation yet. This check stays open until a demo run.'}
                  </p>
                  {scenario.flagged ? (
                    <span className="review-row__flag">
                      <Icon name="flag" size={11} /> Flagged for review
                    </span>
                  ) : null}
                </Link>
              ))}
            </div>
          )}
          <Link className="review-panel-link" to="/app/matrix">
            Open the evidence matrix
            <Icon name="arrow-right" size={14} />
          </Link>
        </section>
      </div>

      <section className="panel overview-identities">
        <div className="section-bar">
          <div>
            <span className="eyebrow">The cast</span>
            <h2>Identities in this demo</h2>
          </div>
          <span className="small text-faint">
            Five identities · <span className="mono">{project?.schema}</span>
          </span>
        </div>
        <div className="identity-strip">
          {IDENTITIES.map((identity) => {
            const count = projectScenarios.filter(
              (scenario) => scenario.identityId === identity.id,
            ).length;
            return (
              <div
                className={`identity-card${identity.kind === 'privileged' ? ' identity-card--priv' : ''}`}
                key={identity.id}
              >
                <span className="identity-card__monogram">{identity.monogram}</span>
                <div className="identity-card__copy">
                  <strong>{identity.label}</strong>
                  <span>{identity.note}</span>
                </div>
                <span className="identity-card__count mono">{count} checks</span>
                {identity.kind === 'privileged' ? <span className="chip chip--violet">N/A</span> : null}
              </div>
            );
          })}
        </div>
        <div className="panel-note">
          <Icon name="lock" size={13} />
          Service role bypasses RLS by design. It is never counted as evidence that a user-facing
          policy works.
        </div>
      </section>
    </div>
  );
}
