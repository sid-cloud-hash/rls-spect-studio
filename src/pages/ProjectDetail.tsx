import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import { Icon } from '../components/ui/Icon';
import { DemoTag, PrivilegedNote, StaticTag } from '../components/ui/StatusPill';
import { RlsBadge } from '../components/workspace/PolicyCoverage';
import { EmptyState } from '../components/ui/EmptyState';
import { MissingRecord } from '../components/workspace/MissingRecord';
import { NewSuiteModal } from '../components/workspace/NewSuiteModal';
import { useDemo } from '../state/DemoStore';
import { useToast } from '../state/ToastProvider';
import { IDENTITIES, IDENTITY_KINDS } from '../data/fixtures';
import { classifyScenario, summarizeResults } from '../lib/classify';
import { formatDate, formatDateTime, pluralize } from '../lib/format';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import type { Suite } from '../lib/types';

export function ProjectDetail() {
  const { projectId = '' } = useParams();
  const navigate = useNavigate();
  const { state, activeProject, setActiveProject, startRun } = useDemo();
  const { pushToast } = useToast();
  const project = state.projects.find((item) => item.id === projectId);
  const [suiteModal, setSuiteModal] = useState(false);
  useDocumentTitle(project?.name ?? 'Project');

  const suites = useMemo(
    () => state.suites.filter((suite) => suite.projectId === projectId),
    [state.suites, projectId],
  );
  const runs = useMemo(
    () =>
      state.runs
        .filter((run) => run.projectId === projectId)
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
    [state.runs, projectId],
  );

  if (!project) {
    return <MissingRecord kind="project" backTo="/app/projects" backLabel="Back to projects" />;
  }

  const projectScenarios = state.scenarios.filter((scenario) => scenario.projectId === project.id);
  const isActive = activeProject?.id === project.id;

  const suiteStats = (suite: Suite) => {
    const scenarios = state.scenarios.filter((scenario) => scenario.suiteId === suite.id);
    const outcomes = scenarios.map((scenario) =>
      classifyScenario({
        identityKind: IDENTITY_KINDS[scenario.identityId] ?? 'authenticated',
        expected: scenario.expected,
        actual: scenario.actual,
        evidence: scenario.evidence,
      }),
    );
    return {
      total: scenarios.length,
      attention: outcomes.filter((outcome) => outcome === 'fail' || outcome === 'review').length,
      untested: outcomes.filter((outcome) => outcome === 'not-tested').length,
    };
  };

  const runnable = suites.filter((suite) =>
    state.scenarios.some((scenario) => scenario.suiteId === suite.id),
  );

  const runAll = () => {
    if (runnable.length === 0) {
      pushToast(
        'Add a demo suite with at least one check before starting a run. No database was contacted.',
        'info',
      );
      return;
    }
    const started = runnable.map((suite) => startRun(suite.id)).filter(Boolean);
    pushToast(
      `${pluralize(started.length, 'demo run')} started. Outcomes are simulated locally and labelled DEMO.`,
      'info',
    );
  };

  const firstSuite = suites.at(0);

  return (
    <div className="page">
      <div className="back-row">
        <Link className="back-link" to="/app/projects">
          <Icon name="arrow-left" size={15} />
          All demo projects
        </Link>
      </div>

      <PageHeader
        eyebrow={
          project.template === 'imported'
            ? `Imported static analysis · ${project.schema}`
            : `Demo project · ${project.schema}`
        }
        title={project.name}
        description={project.description}
        meta={
          <>
            {project.template === 'imported' ? <StaticTag /> : <DemoTag />}
            <span className="mono">{project.schema}</span>
            <span>{pluralize(project.tables.length, 'table')}</span>
            <span>{pluralize(projectScenarios.length, 'check')}</span>
            <span>Created {formatDate(project.createdAt)}</span>
            {isActive ? (
              <span className="chip chip--accent">
                <Icon name="check" size={13} />
                Active demo
              </span>
            ) : (
              <Button
                variant="quiet"
                size="sm"
                onClick={() => {
                  setActiveProject(project.id);
                  pushToast(`${project.name} is now the active demo project.`, 'info');
                }}
              >
                Set as active demo
              </Button>
            )}
          </>
        }
        actions={
          <>
            {project.template === 'imported' ? (
              <Link to={`/app/inventory/${project.id}`} className="btn btn--secondary btn--md">
                <Icon name="shield" size={17} />
                <span>Open policy inventory</span>
              </Link>
            ) : null}
            <Button variant="secondary" icon="play" onClick={runAll}>
              Run project demo
            </Button>
            <Button variant="secondary" icon="plus" onClick={() => { setSuiteModal(true); }}>
              New suite
            </Button>
            {firstSuite ? (
              <Link
                to={`/app/scenarios/new?suite=${firstSuite.id}`}
                className="btn btn--primary btn--md"
              >
                <Icon name="plus" size={17} />
                <span>New scenario</span>
              </Link>
            ) : (
              <Button
                icon="plus"
                onClick={() => {
                  pushToast('Create a demo suite first, then add scenario checks.', 'info');
                  setSuiteModal(true);
                }}
              >
                New scenario
              </Button>
            )}
          </>
        }
      />

      <div className="project-layout">
        <div className="project-layout__main">
          <section className="panel" aria-labelledby="schema-map-heading">
            <div className="panel__head panel__head--split">
              <div>
                <p className="eyebrow">
                  {project.template === 'imported' ? 'Imported schema metadata' : 'Fictional schema'}
                </p>
                <h2 className="panel__title" id="schema-map-heading">
                  Schema map
                </h2>
                <p className="panel__description">
                  {project.template === 'imported'
                    ? 'Parsed from the supplied .sql files. RLS state reflects explicit statements only; absent statements are shown separately from disabled. Not runtime-tested.'
                    : 'Declared demo metadata only. Column types and policy counts are author-written, not introspected from a database.'}
                </p>
              </div>
              <Link to={`/app/matrix?project=${project.id}`} className="btn btn--ghost btn--sm">
                <span>Open matrix</span>
                <Icon name="arrow-right" size={15} />
              </Link>
            </div>
            {project.tables.length === 0 ? (
              <EmptyState
                compact
                icon="database"
                title="No demo tables in this schema"
                description="This fictional project was created without tables. Reset the demo to restore the seeded projects."
              />
            ) : (
              <div className="schema-map">
                {project.tables.map((table) => (
                  <details className="schema-table" key={table.name}>
                    <summary>
                      <span className="schema-table__glyph" aria-hidden="true">
                        <Icon name="database" size={16} />
                      </span>
                      <span className="schema-table__name mono">{table.name}</span>
                      <span className="schema-table__tags">
                        {project.template === 'imported' ? (
                          <RlsBadge
                            state={
                              table.rlsState ?? (table.rlsEnabled ? 'enabled' : 'not-found')
                            }
                          />
                        ) : (
                          <span className={table.rlsEnabled ? 'chip chip--good' : 'chip chip--warn'}>
                            {table.rlsEnabled ? 'RLS enabled' : 'RLS off'}
                          </span>
                        )}
                        <span className="chip chip--muted">
                          {table.policyCount} {table.policyCount === 1 ? 'policy' : 'policies'}
                        </span>
                        <span className="chip chip--muted">{table.columns.length} columns</span>
                      </span>
                      <Icon name="chevron-down" size={16} className="schema-table__chevron" />
                    </summary>
                    <div className="schema-table__body">
                      {table.note ? <p className="schema-table__note">{table.note}</p> : null}
                      <ul className="column-grid">
                        {table.columns.map((column) => (
                          <li key={column.name}>
                            <span className="mono">{column.name}</span>
                            <span className="column-grid__type mono">{column.type}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </details>
                ))}
              </div>
            )}
          </section>

          <section className="panel" aria-labelledby="project-runs-heading">
            <div className="panel__head panel__head--split">
              <div>
                <p className="eyebrow">Simulated history</p>
                <h2 className="panel__title" id="project-runs-heading">
                  Demo runs
                </h2>
              </div>
              <Link to="/app/runs" className="btn btn--ghost btn--sm">
                <span>All runs</span>
                <Icon name="arrow-right" size={15} />
              </Link>
            </div>
            {runs.length === 0 ? (
              <EmptyState
                compact
                icon="activity"
                title="No demo runs for this project yet"
                description="Start a run to generate deterministic, fictional observations. These are simulations, not live RLS results."
                action={
                  <Button variant="secondary" size="sm" icon="play" onClick={runAll}>
                    Run demo
                  </Button>
                }
              />
            ) : (
              <ul className="run-mini-list">
                {runs.slice(0, 5).map((run) => {
                  const suite = state.suites.find((item) => item.id === run.suiteId);
                  const summary = summarizeResults(run.results);
                  return (
                    <li key={run.id}>
                      <Link to={`/app/runs/${run.id}`} className="run-mini">
                        <span className="run-mini__left">
                          <span className="run-mini__id mono">{run.id}</span>
                          <span className="run-mini__suite">{suite?.name ?? 'Demo suite'}</span>
                          <span className="run-mini__time">{formatDateTime(run.startedAt)}</span>
                        </span>
                        <span className="run-mini__right">
                          <span className={`chip ${run.status === 'running' ? 'chip--accent' : ''}`}>
                            {run.status === 'running' ? 'Simulating…' : 'Demo complete'}
                          </span>
                          <span className="run-mini__pct mono">
                            {run.status === 'running' || summary.decided === 0
                              ? '—'
                              : `${summary.agreementPct}%`}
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
        </div>

        <aside className="project-layout__side">
          <section className="panel panel--side" aria-labelledby="project-suites-heading">
            <div className="panel__head panel__head--split">
              <h2 className="panel__title panel__title--sm" id="project-suites-heading">
                Suites
              </h2>
              <Button variant="quiet" size="sm" icon="plus" onClick={() => { setSuiteModal(true); }}>
                New
              </Button>
            </div>
            {suites.length === 0 ? (
              <EmptyState
                compact
                icon="layers"
                title="No demo suites yet"
                description="Group checks by boundary to start defining expected access."
                action={
                  <Button variant="secondary" size="sm" icon="plus" onClick={() => { setSuiteModal(true); }}>
                    Create suite
                  </Button>
                }
              />
            ) : (
              <ul className="side-list">
                {suites.map((suite) => {
                  const stats = suiteStats(suite);
                  return (
                    <li key={suite.id}>
                      <Link to={`/app/suites/${suite.id}`} className="side-list__row">
                        <span className="side-list__main">
                          <span className="side-list__title">{suite.name}</span>
                          <span className="side-list__meta">
                            {stats.total} {stats.total === 1 ? 'check' : 'checks'}
                            {stats.attention > 0 ? ` · ${stats.attention} need attention` : ''}
                            {stats.untested > 0 ? ` · ${stats.untested} untested` : ''}
                          </span>
                        </span>
                        {stats.attention > 0 ? (
                          <span className="status-dot status-dot--review" aria-hidden="true" />
                        ) : null}
                        <Icon name="arrow-right" size={15} />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="panel panel--side" aria-labelledby="project-identities-heading">
            <div className="panel__head">
              <h2 className="panel__title panel__title--sm" id="project-identities-heading">
                Demo identities
              </h2>
              <p className="panel__description">
                Fixed fictional identities used across the workbench.
              </p>
            </div>
            <ul className="identity-mini-list">
              {IDENTITIES.map((identity) => (
                <li key={identity.id}>
                  <span className="avatar avatar--sm" aria-hidden="true">
                    {identity.monogram}
                  </span>
                  <span className="identity-mini-list__copy">
                    <span>{identity.label}</span>
                    <span className="muted small">
                      {identity.kind === 'privileged' ? 'Privileged · excluded' : identity.kind}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            <PrivilegedNote />
          </section>
        </aside>
      </div>

      <NewSuiteModal
        projectId={project.id}
        open={suiteModal}
        onClose={() => { setSuiteModal(false); }}
        onCreated={(suite) => { void navigate(`/app/suites/${suite.id}`); }}
      />
    </div>
  );
}
