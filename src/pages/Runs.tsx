import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import { Icon } from '../components/ui/Icon';
import { DemoTag } from '../components/ui/StatusPill';
import { EmptyState } from '../components/ui/EmptyState';
import { Modal } from '../components/ui/Modal';
import { OutcomeSegments } from '../components/workspace/OutcomeSegments';
import { useDemo } from '../state/DemoStore';
import { useToast } from '../state/ToastProvider';
import { summarizeResults } from '../lib/classify';
import { formatDateTime, formatDuration, pluralize } from '../lib/format';
import { useDocumentTitle } from '../lib/useDocumentTitle';

export function Runs() {
  useDocumentTitle('Demo runs');
  const { state, startRun } = useDemo();
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const [projectFilter, setProjectFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'running' | 'complete'>('all');
  const [query, setQuery] = useState('');
  const [launcher, setLauncher] = useState(false);

  const runs = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return [...state.runs]
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .filter((run) => projectFilter === 'all' || run.projectId === projectFilter)
      .filter((run) => statusFilter === 'all' || run.status === statusFilter)
      .filter((run) => {
        if (!needle) return true;
        const suite = state.suites.find((item) => item.id === run.suiteId);
        const project = state.projects.find((item) => item.id === run.projectId);
        return `${run.id} ${suite?.name ?? ''} ${project?.name ?? ''}`
          .toLowerCase()
          .includes(needle);
      });
  }, [state.runs, state.suites, state.projects, projectFilter, statusFilter, query]);

  const runnable = useMemo(
    () =>
      state.suites
        .map((suite) => {
          const project = state.projects.find((item) => item.id === suite.projectId);
          const checks = state.scenarios.filter((scenario) => scenario.suiteId === suite.id).length;
          return { suite, project, checks };
        })
        .filter((item) => item.checks > 0 && item.project)
        .sort((a, b) => a.project!.name.localeCompare(b.project!.name)),
    [state.suites, state.scenarios, state.projects],
  );

  const launch = (suiteId: string) => {
    const run = startRun(suiteId);
    if (!run) {
      pushToast('That suite has no checks yet. Add expected access first.', 'info');
      return;
    }
    setLauncher(false);
    pushToast(
      `${run.id} started. All observations are simulated, deterministic demo data.`,
      'info',
    );
    navigate(`/app/runs/${run.id}`);
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="Run history"
        title={
          <>
            Every observation, <em className="serif-italic">on the record.</em>
          </>
        }
        description="Demo runs replay a suite against fictional fixtures. Outcomes are deterministic, labelled DEMO and never come from a real database."
        meta={
          <>
            <DemoTag />
            <span>{pluralize(state.runs.length, 'demo run')}</span>
            <span>{state.runs.filter((run) => run.status === 'running').length} simulating</span>
            <span>0 network calls</span>
          </>
        }
        actions={
          <>
            <Link to="/app/reports" className="btn btn--secondary btn--md">
              <Icon name="file" size={17} />
              <span>Reports</span>
            </Link>
            <Button icon="play" onClick={() => setLauncher(true)}>
              Start demo run
            </Button>
          </>
        }
      />

      <div className="toolbar toolbar--wrap">
        <div className="search-field">
          <Icon name="search" size={16} />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search run ID, suite or project"
            aria-label="Search demo runs"
          />
        </div>
        <label className="filter-field">
          <span>Project</span>
          <select value={projectFilter} onChange={(event) => setProjectFilter(event.target.value)}>
            <option value="all">All projects</option>
            {state.projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
        <label className="filter-field">
          <span>Status</span>
          <select
            value={statusFilter}
            onChange={(event) =>
              setStatusFilter(event.target.value as 'all' | 'running' | 'complete')
            }
          >
            <option value="all">All statuses</option>
            <option value="complete">Demo complete</option>
            <option value="running">Simulating</option>
          </select>
        </label>
        <span className="filter-bar__count">
          {runs.length} of {state.runs.length}
        </span>
      </div>

      {state.runs.length === 0 ? (
        <div className="panel">
          <EmptyState
            icon="activity"
            title="No demo runs yet"
            description="Start a run to produce deterministic fictional observations for a suite. Nothing is executed against Supabase."
            action={
              <Button icon="play" onClick={() => setLauncher(true)}>
                Start first demo run
              </Button>
            }
          />
        </div>
      ) : runs.length === 0 ? (
        <div className="panel">
          <EmptyState
            icon="search"
            title="No demo runs match"
            description="Adjust the project, status or search filter to return to the full local history."
            action={
              <Button
                variant="secondary"
                onClick={() => {
                  setProjectFilter('all');
                  setStatusFilter('all');
                  setQuery('');
                }}
              >
                Clear filters
              </Button>
            }
          />
        </div>
      ) : (
        <section className="panel" aria-labelledby="runs-table-heading">
          <div className="panel__head">
            <p className="eyebrow">Simulated ledger</p>
            <h2 className="panel__title" id="runs-table-heading">
              Demo run history
            </h2>
            <p className="panel__description">
              “Agreement” compares observed results with authored intent. Review items and
              privileged checks are excluded from the ratio.
            </p>
          </div>
          <div className="table-scroll">
            <table className="data runs-table">
              <caption className="sr-only">
                Local demo runs. Every observation is simulated and labelled DEMO.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Run</th>
                  <th scope="col">Suite / project</th>
                  <th scope="col">Started</th>
                  <th scope="col">Status</th>
                  <th scope="col">Agreement</th>
                  <th scope="col">Signal</th>
                  <th scope="col">Duration</th>
                  <th scope="col">
                    <span className="sr-only">Open run</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {runs.map((run) => {
                  const suite = state.suites.find((item) => item.id === run.suiteId);
                  const project = state.projects.find((item) => item.id === run.projectId);
                  const summary = summarizeResults(run.results);
                  return (
                    <tr key={run.id}>
                      <th scope="row">
                        <Link to={`/app/runs/${run.id}`} className="mono run-link">
                          {run.id}
                        </Link>
                        <span className="demo-tag demo-tag--row">DEMO</span>
                      </th>
                      <td>
                        <span className="table-stack">
                          <span>{suite?.name ?? 'Demo suite'}</span>
                          <small className="muted">
                            {project?.name ?? 'Demo project'} · {project?.schema ?? '—'}
                          </small>
                        </span>
                      </td>
                      <td>{formatDateTime(run.startedAt)}</td>
                      <td>
                        <span className={`chip ${run.status === 'running' ? 'chip--accent' : 'chip--good'}`}>
                          {run.status === 'running' ? 'Simulating…' : 'Demo complete'}
                        </span>
                      </td>
                      <td>
                        <span className="agreement-cell">
                          <span className="mono">
                            {run.status === 'running' ? '—' : `${summary.agreementPct}%`}
                          </span>
                          <span className="agreement-cell__bar" aria-hidden="true">
                            <span style={{ width: `${summary.agreementPct}%` }} />
                          </span>
                        </span>
                      </td>
                      <td className="runs-table__signal">
                        <OutcomeSegments summary={summary} />
                        <span className="muted small">
                          {summary.pass} agree · {summary.review} review · {summary.fail} mismatch
                        </span>
                      </td>
                      <td className="mono">
                        {run.status === 'running' ? 'Running' : formatDuration(run.durationMs)}
                      </td>
                      <td>
                        <Link
                          to={`/app/runs/${run.id}`}
                          className="btn btn--ghost btn--sm"
                          aria-label={`Open demo run ${run.id}`}
                        >
                          <Icon name="arrow-right" size={15} />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="callout callout--quiet">
        <Icon name="info" size={18} />
        <p>
          Each simulated observation is seeded from the scenario ID, so the same demo inputs
          produce the same outcomes. Unknown observations surface as review — this workbench never
          converts missing evidence into “safe”.
        </p>
      </div>

      <Modal
        open={launcher}
        onClose={() => setLauncher(false)}
        title="Start a demo run"
        description="Choose a suite. Progress takes a few seconds and exists only in this browser."
        footer={
          <Button variant="ghost" onClick={() => setLauncher(false)}>
            Close
          </Button>
        }
      >
        {runnable.length === 0 ? (
          <EmptyState
            compact
            icon="layers"
            title="No runnable demo suites"
            description="A suite needs at least one expected access check before it can simulate observations."
            action={
              <Link to="/app/suites" className="btn btn--primary btn--sm">
                Go to suites
              </Link>
            }
          />
        ) : (
          <ul className="launcher-list">
            {runnable.map(({ suite, project, checks }) => {
              const lastRun = state.runs.find((run) => run.suiteId === suite.id);
              return (
                <li key={suite.id}>
                  <span className="launcher-list__copy">
                    <strong>{suite.name}</strong>
                    <span className="muted small">
                      {project!.name} · {project!.schema} · {checks} checks
                      {lastRun ? ` · last ${lastRun.id}` : ''}
                    </span>
                  </span>
                  <Button size="sm" variant="secondary" icon="play" onClick={() => launch(suite.id)}>
                    Run demo
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
        <p className="form-note">
          Outcomes are simulated deterministically from fictional fixtures. No query, credential
          or Supabase connection is used.
        </p>
      </Modal>
    </div>
  );
}
