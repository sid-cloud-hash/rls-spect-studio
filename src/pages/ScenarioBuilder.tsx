import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import { Icon } from '../components/ui/Icon';
import { DemoTag, PrivilegedNote } from '../components/ui/StatusPill';
import { EmptyState } from '../components/ui/EmptyState';
import { NewSuiteModal } from '../components/workspace/NewSuiteModal';
import { useDemo } from '../state/DemoStore';
import { useToast } from '../state/ToastProvider';
import { IDENTITIES } from '../data/fixtures';
import { cx } from '../lib/cx';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import type { Operation } from '../lib/types';

const OPERATIONS: { value: Operation; hint: string }[] = [
  { value: 'SELECT', hint: 'Read matching rows' },
  { value: 'INSERT', hint: 'Add a row' },
  { value: 'UPDATE', hint: 'Change matching rows' },
  { value: 'DELETE', hint: 'Remove matching rows' },
];

const TESTABLE_IDENTITIES = IDENTITIES.filter((identity) => identity.kind !== 'privileged');
const SERVICE_ROLE = IDENTITIES.find((identity) => identity.kind === 'privileged');

export function ScenarioBuilder() {
  useDocumentTitle('New scenario');
  const { state, activeProject, createScenario } = useDemo();
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const requestedSuite = state.suites.find((suite) => suite.id === searchParams.get('suite'));
  const initialProject =
    state.projects.find(
      (project) =>
        project.id === (requestedSuite?.projectId ?? searchParams.get('project') ?? ''),
    ) ??
    activeProject ??
    state.projects.at(0);
  const initialSuites = state.suites.filter((suite) => suite.projectId === initialProject?.id);
  const initialSuite =
    requestedSuite && requestedSuite.projectId === initialProject?.id
      ? requestedSuite
      : initialSuites.at(0);
  const requestedTable = searchParams.get('table');
  const requestedOperation = searchParams.get('operation');
  const initialTable =
    initialProject?.tables.find((table) => table.name === requestedTable)?.name ??
    initialProject?.tables.at(0)?.name ??
    '';
  const initialOperation: Operation = OPERATIONS.some(
    (operation) => operation.value === requestedOperation,
  )
    ? (requestedOperation as Operation)
    : 'SELECT';

  const [projectId, setProjectId] = useState(initialProject?.id ?? '');
  const [suiteId, setSuiteId] = useState(initialSuite?.id ?? '');
  const [table, setTable] = useState(initialTable);
  const [operation, setOperation] = useState<Operation>(initialOperation);
  const [identityId, setIdentityId] = useState(TESTABLE_IDENTITIES[0].id);
  const [expected, setExpected] = useState<'allow' | 'deny'>('deny');
  const [rationale, setRationale] = useState('');
  const [evidenceNotes, setEvidenceNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [duplicateId, setDuplicateId] = useState<string | null>(null);
  const [suiteModal, setSuiteModal] = useState(false);

  const project = state.projects.find((item) => item.id === projectId);
  const suites = useMemo(
    () => state.suites.filter((suite) => suite.projectId === projectId),
    [state.suites, projectId],
  );
  const suite = suites.find((item) => item.id === suiteId);
  const identity = IDENTITIES.find((item) => item.id === identityId) ?? TESTABLE_IDENTITIES[0];

  const changeProject = (nextId: string) => {
    const nextProject = state.projects.find((item) => item.id === nextId);
    const nextSuites = state.suites.filter((item) => item.projectId === nextId);
    setProjectId(nextId);
    setSuiteId(nextSuites[0]?.id ?? '');
    setTable(nextProject?.tables[0]?.name ?? '');
    setErrors({});
    setFormError('');
    setDuplicateId(null);
  };

  const validate = () => {
    const next: Record<string, string> = {};
    if (!suite) next.suite = 'Choose a demo suite for this check.';
    if (!table) next.table = 'Choose a fictional table.';
    if (!identityId) next.identity = 'Choose a testable identity.';
    if (rationale.trim().length < 12) {
      next.rationale = 'Explain the intended access in at least 12 characters.';
    }
    setErrors(next);
    if (Object.keys(next).length > 0) {
      const focusId =
        next.suite ? 'scenario-suite' : next.table ? 'scenario-table' : 'scenario-rationale';
      window.requestAnimationFrame(() => document.getElementById(focusId)?.focus());
      return false;
    }
    return true;
  };

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError('');
    setDuplicateId(null);
    if (!project || !suite || !validate()) return;

    try {
      createScenario({
        projectId: project.id,
        suiteId: suite.id,
        table,
        operation,
        identityId,
        expected,
        rationale,
        evidenceNotes,
      });
      pushToast(
        `Expected access saved for ${table} ${operation}. It stays untested until a demo run.`,
        'success',
      );
      navigate(`/app/suites/${suite.id}?tab=scenarios`);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'The demo scenario could not be saved.';
      const existing = state.scenarios.find(
        (scenario) =>
          scenario.suiteId === suite.id &&
          scenario.table === table &&
          scenario.operation === operation &&
          scenario.identityId === identityId,
      );
      setDuplicateId(existing?.id ?? null);
      setFormError(message);
    }
  };

  const backTo = suite ? `/app/suites/${suite.id}` : '/app/suites';

  if (!project) {
    return (
      <div className="page">
        <EmptyState
          icon="layers"
          title="No demo project selected"
          description="Create a fictional project before recording expected access."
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
      <div className="back-row">
        <Link className="back-link" to={backTo}>
          <Icon name="arrow-left" size={15} />
          {suite ? `Back to ${suite.name}` : 'All demo suites'}
        </Link>
      </div>

      <PageHeader
        eyebrow="Scenario builder"
        title={
          <>
            Write down what <em className="serif-italic">should</em> happen.
          </>
        }
        description="Record one expected permission at a time. Observed results are never written here — they only arrive from a simulated demo run."
        meta={
          <>
            <DemoTag />
            <span>{project.name}</span>
            <span className="mono">{project.schema}</span>
            <span>No policy executed</span>
          </>
        }
        actions={
          <>
            <Link to={backTo} className="btn btn--ghost btn--md">
              Cancel
            </Link>
            <Button type="submit" form="scenario-form" icon="check">
              Save expected access
            </Button>
          </>
        }
      />

      {suites.length === 0 ? (
        <div className="callout callout--review builder-warning">
          <Icon name="alert" size={19} />
          <div>
            <h3>This project has no demo suite</h3>
            <p>A scenario must belong to a suite. Create one, then return to record expected access.</p>
            <Button size="sm" variant="secondary" icon="plus" onClick={() => { setSuiteModal(true); }}>
              Create demo suite
            </Button>
          </div>
        </div>
      ) : null}

      {formError ? (
        <div className="form-error-summary" role="alert">
          <Icon name="alert" size={18} />
          <div>
            <strong>{formError}</strong>
            {duplicateId ? (
              <p>
                <Link
                  to={`/app/suites/${suite?.id ?? ''}?tab=matrix&cell=${duplicateId}`}
                  className="quiet-link"
                >
                  Inspect the existing check in the matrix
                </Link>
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="builder-layout">
        <form id="scenario-form" className="panel builder-form" onSubmit={submit} noValidate>
          <section className="form-section" aria-labelledby="builder-where">
            <div className="form-section__head">
              <span className="form-section__index mono">01</span>
              <div>
                <h2 id="builder-where">Where does access happen?</h2>
                <p>Pick a demo project, suite and fictional table.</p>
              </div>
            </div>
            <div className="form-row">
              <div className="field">
                <label htmlFor="scenario-project">Demo project</label>
                <select
                  id="scenario-project"
                  value={projectId}
                  onChange={(event) => { changeProject(event.target.value); }}
                >
                  {state.projects.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} · {item.schema}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="scenario-suite">Suite</label>
                <select
                  id="scenario-suite"
                  value={suiteId}
                  onChange={(event) => { setSuiteId(event.target.value); }}
                  aria-invalid={Boolean(errors.suite)}
                  aria-describedby={errors.suite ? 'scenario-suite-error' : undefined}
                  disabled={suites.length === 0}
                >
                  {suites.length === 0 ? <option value="">No demo suites yet</option> : null}
                  {suites.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
                {errors.suite ? (
                  <p className="field-error" id="scenario-suite-error">
                    {errors.suite}
                  </p>
                ) : null}
              </div>
            </div>
            <div className="field">
              <label htmlFor="scenario-table">Table</label>
              <select
                id="scenario-table"
                value={table}
                onChange={(event) => { setTable(event.target.value); }}
                aria-invalid={Boolean(errors.table)}
                aria-describedby={errors.table ? 'scenario-table-error' : 'scenario-table-hint'}
              >
                {project.tables.map((item) => (
                  <option key={item.name} value={item.name}>
                    {project.template === 'imported'
                      ? item.name
                      : `${project.schema}.${item.name}`}{' '}
                    · {item.policyCount}{' '}
                    {project.template === 'imported' ? 'imported policies' : 'fictional policies'}
                  </option>
                ))}
              </select>
              {errors.table ? (
                <p className="field-error" id="scenario-table-error">
                  {errors.table}
                </p>
              ) : (
                <p className="field-hint" id="scenario-table-hint">
                  {project.template === 'imported'
                    ? 'Table and policy counts come from the static migration import, not a live schema.'
                    : 'Names and policy counts are demo metadata, not a live schema.'}
                </p>
              )}
            </div>
          </section>

          <section className="form-section" aria-labelledby="builder-operation">
            <div className="form-section__head">
              <span className="form-section__index mono">02</span>
              <div>
                <h2 id="builder-operation">Which operation?</h2>
                <p>One operation per check keeps evidence readable.</p>
              </div>
            </div>
            <fieldset className="field field--fieldset">
              <legend className="sr-only">Operation</legend>
              <div className="choice-grid choice-grid--four">
                {OPERATIONS.map((item) => (
                  <label
                    key={item.value}
                    className={cx('choice-card', operation === item.value && 'is-selected')}
                  >
                    <input
                      className="sr-only"
                      type="radio"
                      name="operation"
                      value={item.value}
                      checked={operation === item.value}
                      onChange={() => { setOperation(item.value); }}
                    />
                    <span className="choice-card__label mono">{item.value}</span>
                    <span className="choice-card__hint">{item.hint}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </section>

          <section className="form-section" aria-labelledby="builder-identity">
            <div className="form-section__head">
              <span className="form-section__index mono">03</span>
              <div>
                <h2 id="builder-identity">As which identity?</h2>
                <p>Fixed fictional users. The service role cannot be tested as a normal user.</p>
              </div>
            </div>
            <fieldset className="field field--fieldset" id="scenario-identity" tabIndex={-1}>
              <legend className="sr-only">Identity</legend>
              <div className="choice-grid choice-grid--identities">
                {TESTABLE_IDENTITIES.map((item) => (
                  <label
                    key={item.id}
                    className={cx('choice-card choice-card--identity', identityId === item.id && 'is-selected')}
                  >
                    <input
                      className="sr-only"
                      type="radio"
                      name="identity"
                      value={item.id}
                      checked={identityId === item.id}
                      onChange={() => { setIdentityId(item.id); }}
                    />
                    <span className="avatar avatar--sm" aria-hidden="true">
                      {item.monogram}
                    </span>
                    <span>
                      <span className="choice-card__label">{item.shortLabel}</span>
                      <span className="choice-card__hint">{item.label}</span>
                    </span>
                  </label>
                ))}
                {SERVICE_ROLE ? (
                  <label className="choice-card choice-card--identity is-disabled">
                    <input className="sr-only" type="radio" name="identity" disabled />
                    <span className="avatar avatar--sm" aria-hidden="true">
                      {SERVICE_ROLE.monogram}
                    </span>
                    <span>
                      <span className="choice-card__label">
                        {SERVICE_ROLE.shortLabel}
                        <span className="chip chip--muted">N/A</span>
                      </span>
                      <span className="choice-card__hint">Bypasses RLS · never scored</span>
                    </span>
                  </label>
                ) : null}
              </div>
              {errors.identity ? <p className="field-error">{errors.identity}</p> : null}
            </fieldset>
            <PrivilegedNote />
          </section>

          <section className="form-section" aria-labelledby="builder-expectation">
            <div className="form-section__head">
              <span className="form-section__index mono">04</span>
              <div>
                <h2 id="builder-expectation">What do you expect?</h2>
                <p>State intent first. Evidence comes later, and is never assumed.</p>
              </div>
            </div>
            <fieldset className="field field--fieldset">
              <legend className="sr-only">Expected result</legend>
              <div className="choice-grid">
                <label className={cx('choice-card choice-card--expect', expected === 'allow' && 'is-selected')}>
                  <input
                    className="sr-only"
                    type="radio"
                    name="expected"
                    value="allow"
                    checked={expected === 'allow'}
                    onChange={() => { setExpected('allow'); }}
                  />
                  <span className="choice-card__label">Allow</span>
                  <span className="choice-card__hint">
                    This identity should reach matching rows under the intended policy.
                  </span>
                </label>
                <label className={cx('choice-card choice-card--expect', expected === 'deny' && 'is-selected')}>
                  <input
                    className="sr-only"
                    type="radio"
                    name="expected"
                    value="deny"
                    checked={expected === 'deny'}
                    onChange={() => { setExpected('deny'); }}
                  />
                  <span className="choice-card__label">Deny</span>
                  <span className="choice-card__hint">
                    No row should be returned or changed for this identity.
                  </span>
                </label>
              </div>
            </fieldset>
          </section>

          <section className="form-section" aria-labelledby="builder-notes">
            <div className="form-section__head">
              <span className="form-section__index mono">05</span>
              <div>
                <h2 id="builder-notes">Why, and what would you accept as evidence?</h2>
                <p>Write the reasoning a reviewer should see. Demo notes only — no secrets, no real customer data.</p>
              </div>
            </div>
            <div className="field">
              <label htmlFor="scenario-rationale">Rationale</label>
              <textarea
                id="scenario-rationale"
                rows={3}
                value={rationale}
                onChange={(event) => { setRationale(event.target.value); }}
                placeholder="e.g. Anon visitors should never read order rows; the public catalogue path is a separate table."
                aria-invalid={Boolean(errors.rationale)}
                aria-describedby={errors.rationale ? 'scenario-rationale-error' : 'scenario-rationale-hint'}
              />
              {errors.rationale ? (
                <p className="field-error" id="scenario-rationale-error">
                  {errors.rationale}
                </p>
              ) : (
                <p className="field-hint" id="scenario-rationale-hint">
                  At least 12 characters. This is intent, not proof.
                </p>
              )}
            </div>
            <div className="field">
              <label htmlFor="scenario-evidence">
                Evidence notes <span className="field-optional">optional</span>
              </label>
              <textarea
                id="scenario-evidence"
                rows={3}
                value={evidenceNotes}
                onChange={(event) => { setEvidenceNotes(event.target.value); }}
                placeholder="e.g. Accept a filtered SELECT trace plus row counts; any row leak needs a written explanation."
              />
              <p className="field-hint">
                Describe what would count as strong evidence. No credentials or source code.
              </p>
            </div>
          </section>

          <div className="builder-form__foot">
            <p className="muted small">
              Saving writes demo intent to this browser only. No database, policy or user is
              contacted.
            </p>
            <div className="builder-form__actions">
              <Link to={backTo} className="btn btn--ghost btn--md">
                Cancel
              </Link>
              <Button type="submit" icon="check">
                Save expected access
              </Button>
            </div>
          </div>
        </form>

        <aside className="builder-preview" aria-label="Scenario preview">
          <div className="panel panel--preview">
            <div className="panel__head">
              <p className="eyebrow">Live preview</p>
              <h2 className="panel__title panel__title--sm">The check you are writing</h2>
            </div>
            <dl className="preview-list">
              <div>
                <dt>Project</dt>
                <dd>{project.name}</dd>
              </div>
              <div>
                <dt>Suite</dt>
                <dd>{suite?.name ?? 'No suite selected'}</dd>
              </div>
              <div>
                <dt>Object</dt>
                <dd className="mono">
                  {project.template === 'imported' ? table : `${project.schema}.${table || '—'}`}
                </dd>
              </div>
              <div>
                <dt>Operation</dt>
                <dd className="mono">{operation}</dd>
              </div>
              <div>
                <dt>Identity</dt>
                <dd>{identity.label}</dd>
              </div>
              <div>
                <dt>Expected</dt>
                <dd>
                  <span className={`intent-tag intent-tag--${expected}`}>
                    {expected === 'allow' ? 'Allow' : 'Deny'}
                  </span>
                </dd>
              </div>
              <div>
                <dt>Observed</dt>
                <dd>
                  <span className="chip">Not run</span>
                </dd>
              </div>
              <div>
                <dt>Outcome</dt>
                <dd>
                  <span className="status-pill status-pill--not-tested">
                    <span className="status-pill__dot" aria-hidden="true" />
                    Not tested
                  </span>
                </dd>
              </div>
            </dl>
            <div className="preview-note">
              <Icon name="info" size={16} />
              <p>
                {project.template === 'imported'
                  ? 'This check targets a table from a static import. The inventory is not runtime evidence; a later demo run is simulated, labelled DEMO, and remains a separate claim.'
                  : 'A new check begins untested. A demo run later fills a deterministic simulated observation; unknown or weak evidence resolves to review, never safe.'}
              </p>
            </div>
          </div>

          <div className="callout callout--quiet">
            <Icon name="lock" size={18} />
            <p>
              The Supabase <span className="mono">service_role</span> bypasses RLS. It is never a
              normal test identity and is excluded from agreement in this workbench.
            </p>
          </div>
        </aside>
      </div>

      <NewSuiteModal
        projectId={project.id}
        open={suiteModal}
        onClose={() => { setSuiteModal(false); }}
        onCreated={(created) => {
          setSuiteId(created.id);
          setFormError('');
        }}
      />
    </div>
  );
}
