import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import { Icon } from '../components/ui/Icon';
import { EmptyState } from '../components/ui/EmptyState';
import { Modal } from '../components/ui/Modal';
import { StaticTag } from '../components/ui/StatusPill';
import { ClientReportPanel } from '../components/workspace/ClientReportPanel';
import { PolicyCoverage, RlsBadge } from '../components/workspace/PolicyCoverage';
import { useDemo } from '../state/DemoStore';
import { useToast } from '../state/ToastProvider';
import { formatBytes, formatDateTime, pluralize } from '../lib/format';
import { cx } from '../lib/cx';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import type {
  ImportedInventory,
  ImportedPolicy,
  ImportedStatementStatus,
  Project,
} from '../lib/types';

const STATEMENT_LABELS: Record<ImportedStatementStatus, string> = {
  parsed: 'Parsed',
  warning: 'Needs review',
  unsupported: 'Unsupported',
};

function policyExpression(value: string | null, clause: string) {
  if (value === null) {
    return (
      <span className="policy-expr__missing">
        No {clause} clause captured from the supplied files.
      </span>
    );
  }
  return <code>{value}</code>;
}

function PolicyCard({ policy }: { policy: ImportedPolicy }) {
  return (
    <article className="policy-card">
      <div className="policy-card__head">
        <div>
          <h4 className="policy-card__name">{policy.name}</h4>
          <p className="policy-card__sub mono">
            {policy.command} · {policy.mode}
          </p>
        </div>
        <div className="policy-card__tags">
          <span className="chip chip--muted">{policy.command}</span>
          <span className="chip chip--muted">{policy.mode}</span>
          {policy.expressionsTruncated ? (
            <span className="chip chip--warn">Expression truncated</span>
          ) : null}
        </div>
      </div>
      <div className="policy-card__roles">
        <span className="policy-card__label">Roles</span>
        <span>{policy.roles.join(', ')}</span>
      </div>
      <div className="policy-expr">
        <span className="policy-card__label">USING</span>
        {policyExpression(policy.using, 'USING')}
      </div>
      <div className="policy-expr">
        <span className="policy-card__label">WITH CHECK</span>
        {policyExpression(policy.withCheck, 'WITH CHECK')}
      </div>
      <p className="policy-card__source">
        Source{' '}
        <span className="mono">
          {policy.location.file}:{policy.location.line} · statement {policy.location.statement}
        </span>
      </p>
    </article>
  );
}

function ImportedTableSection({
  inventory,
  projectId,
  suiteId,
  displayName,
}: {
  inventory: ImportedInventory;
  projectId: string;
  suiteId?: string;
  displayName: string;
}) {
  const table = inventory.tables.find((item) => item.displayName === displayName);
  if (!table) return null;
  const events = inventory.policyEvents.filter(
    (event) => event.schema === table.schema && event.table === table.name,
  );
  const firstLocation = table.locations.at(0);

  return (
    <section className="panel inventory-table" aria-labelledby={`table-${table.displayName}`}>
      <div className="inventory-table__head">
        <div>
          <p className="eyebrow mono">
            {table.schema} · {table.definedInFiles ? 'CREATE TABLE found' : 'policy target only'}
          </p>
          <h2 className="inventory-table__title" id={`table-${table.displayName}`}>
            {table.displayName}
          </h2>
          <p className="inventory-table__source">
            {firstLocation ? (
              <>
                First source <span className="mono">{firstLocation.file}:{firstLocation.line}</span>
              </>
            ) : (
              'No source location captured.'
            )}
          </p>
        </div>
        <div className="inventory-table__badges">
          <RlsBadge state={table.rls} />
          {!table.definedInFiles ? (
            <span className="chip chip--warn">Table not defined in files</span>
          ) : null}
          <span className="chip chip--muted">
            {pluralize(table.policies.length, 'active policy', 'active policies')}
          </span>
        </div>
      </div>

      {!table.definedInFiles ? (
        <div className="callout callout--review inventory-gap">
          <Icon name="alert" size={18} />
          <p>
            A policy references this table, but no readable CREATE TABLE statement was found. It may
            live in a migration that was not supplied, so columns and constraints are unknown.
          </p>
        </div>
      ) : null}

      <div className="inventory-columns">
        <span className="policy-card__label">Columns</span>
        {table.columns.length === 0 ? (
          <span className="muted small">No column metadata captured.</span>
        ) : (
          <ul className="inventory-columns__list">
            {table.columns.map((column) => (
              <li key={column.name}>
                <span className="mono">{column.name}</span>
                <span className="muted small">{column.type}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="inventory-policies">
        {table.policies.length === 0 ? (
          <div className="inventory-empty-line">
            No policies for this table were found in the supplied files. This is not a judgement
            about the live database.
          </div>
        ) : (
          table.policies.map((policy) => <PolicyCard key={policy.id} policy={policy} />)
        )}
      </div>

      {events.length > 0 ? (
        <details className="inventory-history">
          <summary>
            <span>Policy change history</span>
            <span className="muted small">{pluralize(events.length, 'event')}</span>
            <Icon name="chevron-down" size={15} />
          </summary>
          <ol>
            {events.map((event, index) => (
              <li key={`${event.action}-${event.location.file}-${event.location.line}-${index}`}>
                <span className={cx('chip', event.action === 'dropped' ? 'chip--warn' : 'chip--muted')}>
                  {event.action}
                </span>
                <span className="mono">{event.policyName}</span>
                <span className="muted small">{event.note}</span>
                <span className="mono inventory-history__loc">
                  {event.location.file}:{event.location.line}
                </span>
              </li>
            ))}
          </ol>
        </details>
      ) : null}

      <PolicyCoverage
        table={table}
        projectId={projectId}
        suiteId={suiteId}
        className="inventory-coverage"
      />
    </section>
  );
}

export function PolicyInventory() {
  const { projectId = '' } = useParams();
  const navigate = useNavigate();
  const { state, deleteImportedProject } = useDemo();
  const { pushToast } = useToast();
  const project = state.projects.find((item) => item.id === projectId);
  const inventory = project?.importedInventory;
  const suites = state.suites.filter((suite) => suite.projectId === project?.id);
  const [confirming, setConfirming] = useState(false);
  useDocumentTitle(project?.name ?? 'Policy inventory');

  const counts = useMemo(() => {
    const tables = inventory?.tables ?? [];
    return {
      enabled: tables.filter((table) => table.rls === 'enabled').length,
      disabled: tables.filter((table) => table.rls === 'disabled').length,
      notFound: tables.filter((table) => table.rls === 'not-found').length,
    };
  }, [inventory]);

  if (!project || project.template !== 'imported' || !inventory) {
    return (
      <div className="page">
        <EmptyState
          icon="search"
          titleAs="h1"
          title="That imported inventory isn’t here"
          description="It may have been deleted or the demo was reset in this browser. Import migration files again to build a new static inventory."
          action={
            <Link to="/app/import" className="btn btn--primary btn--md">
              <Icon name="plus" size={15} />
              Import migrations
            </Link>
          }
        />
      </div>
    );
  }

  const deleteInventory = () => {
    deleteImportedProject(project.id);
    setConfirming(false);
    pushToast('Static inventory deleted from this browser. Raw files were never stored.', 'info');
    navigate('/app/inventory');
  };

  return (
    <div className="page">
      <div className="back-row">
        <Link className="back-link" to="/app/inventory">
          <Icon name="arrow-left" size={15} />
          All policy inventories
        </Link>
      </div>

      <PageHeader
        eyebrow="Static policy inventory"
        title={project.name}
        description={project.description}
        meta={
          <>
            <StaticTag />
            <span>{pluralize(inventory.files.length, '.sql file')}</span>
            <span>Imported {formatDateTime(inventory.importedAt)}</span>
            <span>{pluralize(inventory.stats.policies, 'active policy', 'active policies')}</span>
            <span>No database contacted</span>
          </>
        }
        actions={
          <>
            <Link to="/app/import" className="btn btn--secondary btn--md">
              <Icon name="plus" size={15} />
              <span>Import another</span>
            </Link>
            <Button variant="danger" icon="x" onClick={() => { setConfirming(true); }}>
              Delete inventory
            </Button>
          </>
        }
      />

      <div className="callout import-static-note">
        <Icon name="shield" size={20} />
        <div>
          <h3>Static declarations, not runtime evidence</h3>
          <p>
            This page reflects only what the supplied .sql files declare. It never connects to a
            database, executes SQL or claims that a policy was runtime-tested. Missing statements
            may mean the migration set is incomplete. DEMO runs elsewhere in the workbench remain
            simulated and separately labelled.
          </p>
        </div>
      </div>

      <div className="import-stats inventory-stats">
        <div>
          <span>Tables</span>
          <strong>{inventory.stats.tables}</strong>
          <small>{inventory.stats.incompleteTables} not defined in files</small>
        </div>
        <div>
          <span>RLS enabled</span>
          <strong>{counts.enabled}</strong>
          <small>explicit ENABLE found</small>
        </div>
        <div>
          <span>RLS disabled</span>
          <strong>{counts.disabled}</strong>
          <small>explicit DISABLE found</small>
        </div>
        <div>
          <span>RLS not found</span>
          <strong>{counts.notFound}</strong>
          <small>not the same as disabled</small>
        </div>
        <div>
          <span>Policies</span>
          <strong>{inventory.stats.policies}</strong>
          <small>after ordered changes</small>
        </div>
        <div className={inventory.stats.needsReview ? 'is-attention' : undefined}>
          <span>Needs review</span>
          <strong>{inventory.stats.needsReview}</strong>
          <small>of {inventory.stats.totalStatements} statements</small>
        </div>
      </div>

      <ClientReportPanel inventory={inventory} projectName={project.name} />

      {inventory.warnings.length > 0 ? (
        <section className="panel inventory-warnings-panel" aria-labelledby="inventory-warnings-heading">
          <div className="panel__head">
            <p className="eyebrow">Parse warnings</p>
            <h2 className="panel__title panel__title--sm" id="inventory-warnings-heading">
              Review before trusting this inventory
            </h2>
            <p className="panel__description">
              Warnings describe unsupported syntax, incomplete migration sets, duplicate names and
              truncated expressions. They are not security findings.
            </p>
          </div>
          <ul className="inventory-warning-list">
            {inventory.warnings.map((warning) => (
              <li key={warning}>
                <Icon name="alert" size={15} />
                <span>{warning}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="inventory-tables">
        {inventory.tables.map((table) => (
          <ImportedTableSection
            key={`${table.schema}.${table.name}`}
            inventory={inventory}
            projectId={project.id}
            suiteId={suites[0]?.id}
            displayName={table.displayName}
          />
        ))}
      </div>

      <section className="panel inventory-meta" aria-labelledby="inventory-files-heading">
        <div className="panel__head panel__head--split">
          <div>
            <p className="eyebrow">Source metadata</p>
            <h2 className="panel__title panel__title--sm" id="inventory-files-heading">
              Files and statement log
            </h2>
            <p className="panel__description">
              File names, sizes and locations are kept for provenance. Raw file contents were
              discarded after parsing.
            </p>
          </div>
          <StaticTag label="NO RAW SQL STORED" />
        </div>

        <ul className="inventory-files">
          {inventory.files.map((file) => (
            <li key={file.name}>
              <Icon name="file" size={16} />
              <span className="mono">{file.name}</span>
              <span className="muted small">{formatBytes(file.size)}</span>
              <span className="chip chip--muted">{pluralize(file.statements, 'statement')}</span>
            </li>
          ))}
        </ul>

        <details className="inventory-statements">
          <summary>
            <span>Statement log</span>
            <span className="muted small">
              {inventory.stats.parsed} parsed · {inventory.stats.needsReview} need review
            </span>
            <Icon name="chevron-down" size={15} />
          </summary>
          <ol>
            {inventory.statements.map((statement) => (
              <li
                key={`${statement.location.file}-${statement.location.statement}-${statement.kind}`}
              >
                <span
                  className={cx(
                    'chip',
                    statement.status === 'parsed' ? 'chip--good' : 'chip--warn',
                  )}
                >
                  {STATEMENT_LABELS[statement.status]}
                </span>
                <span className="mono">
                  {statement.location.file}:{statement.location.line}
                </span>
                <span>{statement.kind}</span>
                <span className="muted small">{statement.summary}</span>
              </li>
            ))}
          </ol>
        </details>
      </section>

      <div className="callout callout--quiet">
        <Icon name="info" size={18} />
        <p>
          Coverage hints and suggested tests are prompts derived from static policy commands. A
          missing policy is not proof of a vulnerability, and an imported inventory is not a
          security certification. Any demo run remains deterministic local simulation, clearly
          marked DEMO.
        </p>
      </div>

      <Modal
        open={confirming}
        onClose={() => { setConfirming(false); }}
        title="Delete this static inventory?"
        description="This removes the imported inventory, its imported-checks suite, any checks you created and any local demo runs for this project."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => { setConfirming(false); }} data-autofocus>
              Keep inventory
            </Button>
            <Button variant="danger" icon="x" onClick={deleteInventory}>
              Delete inventory
            </Button>
          </>
        }
      >
        <p className="inventory-delete-copy">
          Raw .sql files were never stored, so there is no source copy to delete. This action cannot
          be undone. Other demo projects are not affected.
        </p>
      </Modal>
    </div>
  );
}

function ImportedProjectCard({ project }: { project: Project }) {
  const inventory = project.importedInventory;
  const enabled = inventory?.tables.filter((table) => table.rls === 'enabled').length ?? 0;
  return (
    <li>
      <article className="import-project-card">
        <div className="import-project-card__mark" aria-hidden="true">
          <Icon name="shield" size={22} />
        </div>
        <div className="import-project-card__main">
          <div className="import-project-card__top">
            <div>
              <p className="eyebrow mono">{project.schema}</p>
              <h3>
                <Link to={`/app/inventory/${project.id}`}>{project.name}</Link>
              </h3>
              <p className="muted small">{project.description}</p>
            </div>
            <StaticTag />
          </div>
          <dl className="import-project-card__stats">
            <div>
              <dt>Files</dt>
              <dd>{inventory?.files.length ?? 0}</dd>
            </div>
            <div>
              <dt>Tables</dt>
              <dd>{inventory?.stats.tables ?? project.tables.length}</dd>
            </div>
            <div>
              <dt>RLS enabled</dt>
              <dd>{enabled}</dd>
            </div>
            <div>
              <dt>Policies</dt>
              <dd>{inventory?.stats.policies ?? 0}</dd>
            </div>
            <div>
              <dt>Needs review</dt>
              <dd>{inventory?.stats.needsReview ?? 0}</dd>
            </div>
          </dl>
          <div className="import-project-card__foot">
            <span className="muted small">
              Imported {inventory ? formatDateTime(inventory.importedAt) : formatDateTime(project.createdAt)}
            </span>
            <Link to={`/app/inventory/${project.id}`} className="btn btn--secondary btn--sm">
              <span>Open inventory</span>
              <Icon name="arrow-right" size={15} />
            </Link>
          </div>
        </div>
      </article>
    </li>
  );
}

export function PolicyImports() {
  useDocumentTitle('Policy inventories');
  const { state } = useDemo();
  const imported = state.projects.filter((project) => project.template === 'imported');

  return (
    <div className="page">
      <PageHeader
        eyebrow="Static policy inventory"
        title={
          <>
            Declared access, <em className="serif-italic">on the record.</em>
          </>
        }
        description="Saved inventories parsed from PostgreSQL or Supabase migration files. These are static declarations with source provenance — not runtime tests and not security certifications."
        meta={
          <>
            <StaticTag />
            <span>{pluralize(imported.length, 'saved inventory', 'saved inventories')}</span>
            <span>Stored in this browser only</span>
            <span>No SQL executed</span>
          </>
        }
        actions={
          <Link to="/app/import" className="btn btn--primary btn--md">
            <Icon name="plus" size={17} />
            <span>Import migrations</span>
          </Link>
        }
      />

      <section className="panel" aria-labelledby="saved-imports-heading">
        <div className="panel__head">
          <p className="eyebrow">Local ledger</p>
          <h2 className="panel__title" id="saved-imports-heading">
            Saved static inventories
          </h2>
          <p className="panel__description">
            Only parsed metadata is stored: tables, policies, source locations and warnings. Raw
            migration text is not persisted.
          </p>
        </div>

        {imported.length === 0 ? (
          <EmptyState
            icon="shield"
            title="No static inventories yet"
            description="Import one or more .sql migration files to inventory tables, explicit RLS state and policies with source locations."
            action={
              <Link to="/app/import" className="btn btn--primary btn--md">
                <Icon name="plus" size={17} />
                <span>Import migrations</span>
              </Link>
            }
          />
        ) : (
          <ul className="import-project-list">
            {imported.map((project) => (
              <ImportedProjectCard key={project.id} project={project} />
            ))}
          </ul>
        )}
      </section>

      <div className="callout callout--quiet">
        <Icon name="info" size={18} />
        <p>
          Imported inventories coexist with the fictional demo projects. Static import metadata is
          visibly separate from DEMO simulations: no imported inventory has been runtime-tested,
          and no policy is labelled safe from a string match.
        </p>
      </div>
    </div>
  );
}
