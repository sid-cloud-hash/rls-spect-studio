import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import { Icon } from '../components/ui/Icon';
import { DemoTag } from '../components/ui/StatusPill';
import { EmptyState } from '../components/ui/EmptyState';
import { NewSuiteModal } from '../components/workspace/NewSuiteModal';
import { OutcomeSegments } from '../components/workspace/OutcomeSegments';
import { useDemo } from '../state/DemoStore';
import { useToast } from '../state/ToastProvider';
import { IDENTITY_KINDS } from '../data/fixtures';
import { summarizeResults, toScenarioResult } from '../lib/classify';
import { formatDate } from '../lib/format';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import type { Suite } from '../lib/types';

export function Suites() {
  useDocumentTitle('Test suites');
  const { state, activeProject, startRun } = useDemo();
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const requestedProject = searchParams.get('project');
  const project =
    state.projects.find((item) => item.id === requestedProject) ?? activeProject ?? state.projects.at(0);
  const [creating, setCreating] = useState(() => searchParams.get('new') === '1');

  const suites = useMemo(() => {
    if (!project) return [];
    const needle = query.trim().toLowerCase();
    return state.suites
      .filter((suite) => suite.projectId === project.id)
      .filter((suite) =>
        needle ? `${suite.name} ${suite.description}`.toLowerCase().includes(needle) : true,
      );
  }, [state.suites, project, query]);

  const suiteSummary = (suite: Suite) => {
    const scenarios = state.scenarios.filter((scenario) => scenario.suiteId === suite.id);
    const results = scenarios.map((scenario) =>
      toScenarioResult(scenario, IDENTITY_KINDS[scenario.identityId] ?? 'authenticated'),
    );
    const latestRun = state.runs
      .filter((run) => run.suiteId === suite.id)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .at(0);
    return { scenarios, results, summary: summarizeResults(results), latestRun };
  };

  const startSuite = (suite: Suite, checkCount: number) => {
    if (checkCount === 0) {
      pushToast(
        `“${suite.name}” has no checks yet. Add expected access before running the demo.`,
        'info',
      );
      return;
    }
    const run = startRun(suite.id);
    if (run) {
      pushToast(
        `${run.id} is simulating locally. Observations are deterministic demo data, not live RLS output.`,
        'info',
      );
      navigate(`/app/runs/${run.id}`);
    }
  };

  if (!project) {
    return (
      <div className="page">
        <EmptyState
          icon="layers"
          title="No demo project to hold suites"
          description="Create a fictional project first, then add suites and expected access checks."
          action={
            <Link to="/app/projects" className="btn btn--primary btn--md">
              Go to projects
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="Suite library"
        title={
          <>
            Group the boundaries <em className="serif-italic">you care about.</em>
          </>
        }
        description="A suite is a set of expected access checks across one fictional schema. Open a suite to edit scenarios or inspect its matrix."
        meta={
          <>
            <DemoTag />
            <Link to={`/app/projects/${project.id}`} className="quiet-link">
              {project.name}
            </Link>
            <span className="mono">{project.schema}</span>
            <span>{suites.length} suites shown</span>
          </>
        }
        actions={
          <>
            <Button variant="secondary" icon="grid" onClick={() => { void navigate('/app/matrix'); }}>
              Access matrix
            </Button>
            <Button icon="plus" onClick={() => { setCreating(true); }}>
              New suite
            </Button>
          </>
        }
      />

      <div className="toolbar">
        <div className="search-field search-field--wide">
          <Icon name="search" size={16} />
          <input
            type="search"
            value={query}
            onChange={(event) => { setQuery(event.target.value); }}
            placeholder="Search suites by name or intent"
            aria-label="Search demo suites"
          />
        </div>
        <span className="toolbar__note">
          <Icon name="info" size={15} />
          Demo suites only. No policy is executed.
        </span>
      </div>

      {state.suites.filter((suite) => suite.projectId === project.id).length === 0 ? (
        <div className="panel">
          <EmptyState
            icon="layers"
            title="No demo suites in this project yet"
            description="Create a suite such as “Customer isolation”, then add table, identity and expected access checks."
            action={
              <Button icon="plus" onClick={() => { setCreating(true); }}>
                Create first suite
              </Button>
            }
          />
        </div>
      ) : suites.length === 0 ? (
        <div className="panel">
          <EmptyState
            icon="search"
            title="No suites match that search"
            description={`Nothing matches “${query.trim()}” in this demo project.`}
            action={
              <Button variant="secondary" onClick={() => { setQuery(''); }}>
                Clear search
              </Button>
            }
          />
        </div>
      ) : (
        <div className="suite-grid">
          {suites.map((suite, index) => {
            const { scenarios, summary, latestRun } = suiteSummary(suite);
            const attention = summary.fail + summary.review;
            return (
              <article className="suite-card" key={suite.id}>
                <div className="suite-card__top">
                  <span className="suite-card__index mono">S{String(index + 1).padStart(2, '0')}</span>
                  <span className="chip">{project.schema}</span>
                  {attention > 0 ? (
                    <span className="chip chip--warn">
                      <Icon name="alert" size={13} />
                      {attention} need attention
                    </span>
                  ) : scenarios.length > 0 ? (
                    <span className="chip chip--good">
                      <Icon name="check" size={13} />
                      No open mismatch
                    </span>
                  ) : (
                    <span className="chip">Empty</span>
                  )}
                </div>
                <div className="suite-card__body">
                  <h2 className="suite-card__title">
                    <Link to={`/app/suites/${suite.id}`}>{suite.name}</Link>
                  </h2>
                  <p className="suite-card__description">{suite.description}</p>
                </div>
                <div className="suite-card__metrics">
                  <div>
                    <span className="suite-card__metric-label">Checks</span>
                    <strong>{scenarios.length}</strong>
                  </div>
                  <div>
                    <span className="suite-card__metric-label">Agreement</span>
                    <strong>
                      {summary.decided > 0 ? `${summary.agreementPct}%` : '—'}
                      {summary.decided > 0 ? <small>decided</small> : <small>not run</small>}
                    </strong>
                  </div>
                  <div>
                    <span className="suite-card__metric-label">Last run</span>
                    <strong>
                      {latestRun ? (
                        <Link to={`/app/runs/${latestRun.id}`} className="quiet-link mono">
                          {latestRun.id}
                        </Link>
                      ) : (
                        <span className="muted">None</span>
                      )}
                      <small>{latestRun ? formatDate(latestRun.startedAt) : 'Local demo only'}</small>
                    </strong>
                  </div>
                </div>
                <OutcomeSegments
                  summary={summary}
                  label={`${suite.name}: ${summary.pass} agree, ${summary.fail} mismatch, ${summary.review} need review, ${summary.notTested} not tested`}
                />
                <div className="suite-card__legend">
                  <span>
                    <i className="legend-dot segment--pass" aria-hidden="true" />
                    {summary.pass} agree
                  </span>
                  <span>
                    <i className="legend-dot segment--fail" aria-hidden="true" />
                    {summary.fail} mismatch
                  </span>
                  <span>
                    <i className="legend-dot segment--review" aria-hidden="true" />
                    {summary.review} review
                  </span>
                  <span>
                    <i className="legend-dot segment--untested" aria-hidden="true" />
                    {summary.notTested} untested
                  </span>
                </div>
                <div className="suite-card__foot">
                  <Button
                    variant="quiet"
                    size="sm"
                    icon="play"
                    onClick={() => { startSuite(suite, scenarios.length); }}
                  >
                    Run demo
                  </Button>
                  <Link to={`/app/matrix?suite=${suite.id}&project=${project.id}`} className="btn btn--ghost btn--sm">
                    Matrix
                  </Link>
                  <Link
                    to={`/app/suites/${suite.id}`}
                    className="btn btn--secondary btn--sm suite-card__open"
                  >
                    <span>Open suite</span>
                    <Icon name="arrow-right" size={15} />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <NewSuiteModal
        projectId={project.id}
        open={creating}
        onClose={() => { setCreating(false); }}
        onCreated={(suite) => { void navigate(`/app/suites/${suite.id}`); }}
      />
    </div>
  );
}
