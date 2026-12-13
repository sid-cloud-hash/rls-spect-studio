import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import { Icon } from '../components/ui/Icon';
import { EmptyState } from '../components/ui/EmptyState';
import { DemoTag } from '../components/ui/StatusPill';
import { Modal } from '../components/ui/Modal';
import { useDemo } from '../state/DemoStore';
import { useToast } from '../state/ToastProvider';
import { formatDate } from '../lib/format';
import { cx } from '../lib/cx';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import type { Project } from '../lib/types';

const NEW_PROJECT_CALLBACK = 'new-project-form';

export function Projects() {
  useDocumentTitle('Projects');
  const { state, activeProject, setActiveProject, createProject } = useDemo();
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [schema, setSchema] = useState('');
  const [description, setDescription] = useState('');
  const [template, setTemplate] = useState<'customer' | 'content'>('customer');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const projects = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return [...state.projects]
      .sort((a, b) => a.name.localeCompare(b.name))
      .filter((project) =>
        needle
          ? `${project.name} ${project.schema} ${project.description}`
              .toLowerCase()
              .includes(needle)
          : true,
      );
  }, [state.projects, query]);

  const resetForm = () => {
    setName('');
    setSchema('');
    setDescription('');
    setTemplate('customer');
    setErrors({});
  };

  const closeModal = () => {
    setCreating(false);
    resetForm();
  };

  const handleCreate = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (name.trim().length < 3) {
      next.name = 'Give the demo project a name of at least 3 characters.';
    }
    if (!/^[a-z][a-z0-9_]{2,29}$/.test(schema.trim())) {
      next.schema = 'Use lowercase letters, numbers and underscores, starting with a letter.';
    } else if (
      state.projects.some((project) => project.schema.toLowerCase() === schema.trim().toLowerCase())
    ) {
      next.schema = 'That schema name is already used by another demo project.';
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const created = createProject({
      name,
      schema,
      description,
      template,
    });
    closeModal();
    pushToast(
      `Demo project “${created.project.name}” created with a First pass suite. No database was touched.`,
      'success',
    );
    navigate(`/app/projects/${created.project.id}`);
  };

  const lastRunFor = (projectId: string) => {
    const runs = state.runs
      .filter((run) => run.projectId === projectId)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    return runs.at(0);
  };

  const activeSelections = (project: Project) => project.id === activeProject?.id;

  return (
    <div className="page">
      <PageHeader
        eyebrow="Demo workspaces"
        title={
          <>
            Schemas, held <em className="serif-italic">in the open.</em>
          </>
        }
        description="Each project holds a fictional schema, its tables and the questions you want to ask about row-level access. Every record below is local demo data."
        meta={
          <>
            <DemoTag />
            <span>{state.projects.length} demo projects</span>
            <span>{state.projects.reduce((sum, project) => sum + project.tables.length, 0)} tables</span>
            <span>0 live connections</span>
          </>
        }
        actions={
          <>
            <Button variant="secondary" icon="grid" onClick={() => { void navigate('/app/matrix'); }}>
              Open matrix
            </Button>
            <Button icon="plus" onClick={() => { setCreating(true); }}>
              New demo project
            </Button>
          </>
        }
      />

      <section className="panel projects-panel" aria-labelledby="project-list-heading">
        <div className="panel__head panel__head--split">
          <div>
            <p className="eyebrow">Project ledger</p>
            <h2 id="project-list-heading" className="panel__title">
              {query ? 'Matching demo projects' : 'All demo projects'}
            </h2>
          </div>
          <div className="search-field">
            <Icon name="search" size={16} />
            <input
              type="search"
              value={query}
              onChange={(event) => { setQuery(event.target.value); }}
              placeholder="Search name, schema or intent"
              aria-label="Search demo projects"
            />
          </div>
        </div>

        {projects.length === 0 ? (
          <EmptyState
            icon="search"
            title="No demo projects match that search"
            description={`Nothing covers “${query.trim()}”. Clear the search or create a fresh fictional schema.`}
            action={
              <Button variant="secondary" onClick={() => { setQuery(''); }}>
                Clear search
              </Button>
            }
          />
        ) : (
          <ul className="project-list">
            {projects.map((project) => {
              const isActive = activeSelections(project);
              const lastRun = lastRunFor(project.id);
              const suiteCount = state.suites.filter(
                (suite) => suite.projectId === project.id,
              ).length;
              const checkCount = state.scenarios.filter(
                (scenario) => scenario.projectId === project.id,
              ).length;
              return (
                <li key={project.id}>
                  <article className={cx('project-card', isActive && 'is-active')}>
                    <div className="project-card__mark" aria-hidden="true">
                      <span>{project.schema.slice(0, 2)}</span>
                      <small>{project.tables.length} tables</small>
                    </div>
                    <div className="project-card__main">
                      <div className="project-card__top">
                        <div>
                          <p className="project-card__schema mono">{project.schema}</p>
                          <h3 className="project-card__title">
                            <Link to={`/app/projects/${project.id}`}>{project.name}</Link>
                          </h3>
                          <p className="project-card__description">{project.description}</p>
                        </div>
                        {isActive ? (
                          <span className="chip chip--accent">
                            <Icon name="check" size={13} />
                            Active demo
                          </span>
                        ) : (
                          <span className="chip">Inactive</span>
                        )}
                      </div>
                      <dl className="project-card__stats">
                        <div>
                          <dt>Suites</dt>
                          <dd>{suiteCount}</dd>
                        </div>
                        <div>
                          <dt>Checks</dt>
                          <dd>{checkCount}</dd>
                        </div>
                        <div>
                          <dt>Tables</dt>
                          <dd>{project.tables.length}</dd>
                        </div>
                        <div>
                          <dt>Last demo run</dt>
                          <dd>
                            {lastRun ? (
                              <Link to={`/app/runs/${lastRun.id}`} className="quiet-link">
                                {formatDate(lastRun.startedAt)}
                              </Link>
                            ) : (
                              <span className="muted">Not yet run</span>
                            )}
                          </dd>
                        </div>
                      </dl>
                      <div className="project-card__foot">
                        <span className="muted small">
                          Created {formatDate(project.createdAt)} · local demo data only
                        </span>
                        <div className="project-card__actions">
                          {!isActive ? (
                            <Button
                              variant="quiet"
                              size="sm"
                              onClick={() => {
                                setActiveProject(project.id);
                                pushToast(
                                  `${project.name} is now the active demo project.`,
                                  'info',
                                );
                              }}
                            >
                              Set active
                            </Button>
                          ) : null}
                          <Link
                            to={`/app/projects/${project.id}`}
                            className="btn btn--secondary btn--sm"
                            onClick={() => { setActiveProject(project.id); }}
                          >
                            <span>Open project</span>
                            <Icon name="arrow-right" size={15} />
                          </Link>
                        </div>
                      </div>
                    </div>
                  </article>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className="callout callout--quiet">
        <Icon name="info" size={18} />
        <p>
          Demo projects are stored in this browser only. They contain fictional table names,
          identities and expectations. RLSpect Studio has no database connection, so
          creating a project never reads or writes a real schema.
        </p>
      </div>

      <Modal
        open={creating}
        onClose={closeModal}
        title="Create a demo project"
        description="This scaffolds fictional tables and expectations locally. Nothing is provisioned or inspected."
        footer={
          <>
            <Button variant="ghost" onClick={closeModal}>
              Cancel
            </Button>
            <Button type="submit" form={NEW_PROJECT_CALLBACK} icon="plus">
              Create demo project
            </Button>
          </>
        }
      >
        <form id={NEW_PROJECT_CALLBACK} className="form-stack" onSubmit={handleCreate} noValidate>
          <div className="field">
            <label htmlFor="project-name">Project name</label>
            <input
              id="project-name"
              name="name"
              value={name}
              onChange={(event) => { setName(event.target.value); }}
              placeholder="e.g. Northwind · Billing"
              aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? 'project-name-error' : undefined}
              data-autofocus
            />
            {errors.name ? (
              <p className="field-error" id="project-name-error">
                {errors.name}
              </p>
            ) : null}
          </div>

          <div className="form-row">
            <div className="field">
              <label htmlFor="project-schema">Schema name</label>
              <input
                id="project-schema"
                name="schema"
                className="mono"
                value={schema}
                onChange={(event) => { setSchema(event.target.value.toLowerCase()); }}
                placeholder="billing"
                aria-invalid={Boolean(errors.schema)}
                aria-describedby={errors.schema ? 'project-schema-error' : 'project-schema-hint'}
              />
              {errors.schema ? (
                <p className="field-error" id="project-schema-error">
                  {errors.schema}
                </p>
              ) : (
                <p className="field-hint" id="project-schema-hint">
                  Lowercase identifier used in the demo matrix.
                </p>
              )}
            </div>
            <div className="field">
              <label htmlFor="project-template">Starting tables</label>
              <select
                id="project-template"
                name="template"
                value={template}
                onChange={(event) => { setTemplate(event.target.value as 'customer' | 'content'); }}
              >
                <option value="customer">Customer records (4 tables)</option>
                <option value="content">Editorial content (4 tables)</option>
              </select>
              <p className="field-hint">Fictional columns and policy counts.</p>
            </div>
          </div>

          <div className="field">
            <label htmlFor="project-description">
              Intent <span className="field-optional">optional</span>
            </label>
            <textarea
              id="project-description"
              name="description"
              rows={3}
              value={description}
              maxLength={200}
              onChange={(event) => { setDescription(event.target.value); }}
              placeholder="What should this demo prove about row-level access?"
            />
            <p className="field-hint">{description.length}/200 characters</p>
          </div>

          <p className="form-note">
            A “First pass” suite is created automatically. You will add identities and expected
            permissions next. Demo only — no Supabase project is contacted.
          </p>
        </form>
      </Modal>
    </div>
  );
}
