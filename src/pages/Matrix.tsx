import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PageHeader } from '../components/ui/PageHeader';
import { Icon } from '../components/ui/Icon';
import { DemoTag } from '../components/ui/StatusPill';
import { EmptyState } from '../components/ui/EmptyState';
import { AccessMatrix } from '../components/workspace/AccessMatrix';
import { useDemo } from '../state/DemoStore';
import { useToast } from '../state/ToastProvider';
import { IDENTITY_KINDS } from '../data/fixtures';
import { classifyScenario } from '../lib/classify';
import { useDocumentTitle } from '../lib/useDocumentTitle';

export function Matrix() {
  useDocumentTitle('Access matrix');
  const { state, activeProject, setActiveProject } = useDemo();
  const { pushToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const requestedProject = searchParams.get('project');
  const project =
    state.projects.find((item) => item.id === requestedProject) ?? activeProject ?? state.projects.at(0);
  const requestedSuite = searchParams.get('suite');
  const suite =
    project && requestedSuite
      ? state.suites.find((item) => item.id === requestedSuite && item.projectId === project.id)
      : undefined;

  const scenarios = useMemo(() => {
    if (!project) return [];
    return state.scenarios.filter(
      (scenario) =>
        scenario.projectId === project.id && (!suite || scenario.suiteId === suite.id),
    );
  }, [state.scenarios, project, suite]);

  const suites = useMemo(
    () => (project ? state.suites.filter((item) => item.projectId === project.id) : []),
    [state.suites, project],
  );

  const attention = scenarios.filter((scenario) => {
    const outcome = classifyScenario({
      identityKind: IDENTITY_KINDS[scenario.identityId] ?? 'authenticated',
      expected: scenario.expected,
      actual: scenario.actual,
      evidence: scenario.evidence,
    });
    return outcome === 'review' || outcome === 'fail' || outcome === 'not-tested';
  }).length;

  const updateScope = (nextProjectId: string, nextSuiteId: string) => {
    const params = new URLSearchParams();
    params.set('project', nextProjectId);
    if (nextSuiteId !== 'all') params.set('suite', nextSuiteId);
    setSearchParams(params, { replace: true });
  };

  const cellId = searchParams.get('cell');

  if (!project) {
    return (
      <div className="page">
        <EmptyState
          icon="grid"
          title="No demo project to inspect"
          description="Create a fictional project and a few expected access checks first."
          action={
            <Link to="/app/projects" className="btn btn--primary btn--md">
              Go to projects
            </Link>
          }
        />
      </div>
    );
  }

  const actionSuite = suite ?? suites.at(0);
  const projectScope = `?project=${encodeURIComponent(project.id)}`;
  const suiteDetailPath = actionSuite ? `/app/suites/${actionSuite.id}` : `/app/suites${projectScope}`;
  const newScenarioPath = actionSuite
    ? `/app/scenarios/new?suite=${actionSuite.id}`
    : `/app/scenarios/new${projectScope}`;

  return (
    <div className="page">
      <PageHeader
        eyebrow="The workbench"
        title={
          <>
            See access as a <em className="serif-italic">lattice,</em> not a verdict.
          </>
        }
        description="Compare what you expect each identity can do with what the demo run observed. Empty cells are untested, not fine."
        meta={
          <>
            <DemoTag />
            <Link to={`/app/projects/${project.id}`} className="quiet-link">
              {project.name}
            </Link>
            <span className="mono">{project.schema}</span>
            <span>{scenarios.length} checks in scope</span>
            {attention > 0 ? (
              <span className="chip chip--warn">
                <Icon name="alert" size={13} />
                {attention} need attention
              </span>
            ) : null}
          </>
        }
        actions={
          <>
            <Link
              to={suiteDetailPath}
              className="btn btn--secondary btn--md"
            >
              <Icon name="layers" size={17} />
              <span>Suite detail</span>
            </Link>
            <Link
              to={newScenarioPath}
              className="btn btn--primary btn--md"
            >
              <Icon name="plus" size={17} />
              <span>New scenario</span>
            </Link>
          </>
        }
      />

      <div className="scope-bar">
        <label className="filter-field">
          <span>Project</span>
          <select
            value={project.id}
            onChange={(event) => {
              setActiveProject(event.target.value);
              updateScope(event.target.value, 'all');
              pushToast('Matrix scope changed. Frozen demo data only.', 'info');
            }}
          >
            {state.projects.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label className="filter-field">
          <span>Suite scope</span>
          <select
            value={suite?.id ?? 'all'}
            onChange={(event) => { updateScope(project.id, event.target.value); }}
          >
            <option value="all">All suites · {project.tables.length} tables</option>
            {suites.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        {suite ? (
          <Link to={`/app/suites/${suite.id}?tab=matrix`} className="scope-bar__link">
            Open suite view
            <Icon name="arrow-up-right" size={14} />
          </Link>
        ) : null}
        <p className="scope-bar__note">
          <Icon name="lock" size={15} />
          Service role bypasses RLS. It appears privileged and is excluded from agreement.
        </p>
      </div>

      {scenarios.length === 0 ? (
        <div className="panel">
          <EmptyState
            icon="grid"
            title="No checks in this scope yet"
            description="The matrix draws only from expected access checks you have written. Nothing is inferred from a database."
            action={
              <Link
                to={newScenarioPath}
                className="btn btn--primary btn--md"
              >
                Add an expected access check
              </Link>
            }
          />
        </div>
      ) : (
        <AccessMatrix
          scenarios={scenarios}
          tables={project.tables}
          schema={project.schema}
          initialCellId={cellId}
          scopeLabel={suite ? `${project.name} · ${suite.name}` : `${project.name} · all suites`}
        />
      )}
    </div>
  );
}
