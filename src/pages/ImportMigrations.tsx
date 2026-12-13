import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import { Icon } from '../components/ui/Icon';
import { EmptyState } from '../components/ui/EmptyState';
import { StaticTag } from '../components/ui/StatusPill';
import { RlsBadge } from '../components/workspace/PolicyCoverage';
import { useDemo } from '../state/DemoStore';
import { useToast } from '../state/ToastProvider';
import { formatBytes, formatDateTime, pluralize } from '../lib/format';
import { SQL_IMPORT_LIMITS, parseMigrationFiles } from '../lib/sqlImport';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import type { MigrationFileInput, ParseMigrationResult } from '../lib/types';
import notelySchemaSql from '../../examples/vulnerable-demo/migrations/20261201090000_notely_schema.sql?raw';
import notelyPoliciesSql from '../../examples/vulnerable-demo/migrations/20261201091000_notely_policies.sql?raw';

const EXAMPLE_SCHEMA_SQL = `-- Example only: fictional commerce schema.
CREATE TABLE public.orders (
  id uuid PRIMARY KEY,
  customer_id uuid NOT NULL,
  total_cents integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY orders_select_own ON public.orders
  FOR SELECT TO authenticated
  USING (customer_id = auth.uid());
CREATE POLICY orders_insert_own ON public.orders
  FOR INSERT TO authenticated
  WITH CHECK (customer_id = auth.uid());

CREATE TABLE public.order_items (
  id uuid PRIMARY KEY,
  order_id uuid NOT NULL,
  sku text NOT NULL,
  quantity integer NOT NULL DEFAULT 1
);
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY order_items_read ON public.order_items
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id = order_id AND o.customer_id = auth.uid()
  ));
`;

const EXAMPLE_POLICIES_SQL = `-- Example only: policies and one deliberate gap.
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY audit_log_admin ON public.audit_log
  FOR SELECT TO authenticated USING (false);
CREATE POLICY orders_update_own ON public.orders
  FOR UPDATE TO authenticated
  USING (customer_id = auth.uid())
  WITH CHECK (customer_id = auth.uid());
ALTER TABLE public.orders FORCE ROW LEVEL SECURITY;
CREATE INDEX orders_customer_idx ON public.orders (customer_id);
`;

function buildExampleFiles(): File[] {
  return [
    new File([EXAMPLE_SCHEMA_SQL], '001_orders_schema.sql', { type: 'text/plain' }),
    new File([EXAMPLE_POLICIES_SQL], '002_orders_policies.sql', { type: 'text/plain' }),
  ];
}

/** The fictional, deliberately vulnerable schema behind the sample client report. */
function buildVulnerableExampleFiles(): File[] {
  return [
    new File([notelySchemaSql], '20261201090000_notely_schema.sql', { type: 'text/plain' }),
    new File([notelyPoliciesSql], '20261201091000_notely_policies.sql', { type: 'text/plain' }),
  ];
}

function validateFiles(existing: File[], incoming: File[]): { next: File[]; errors: string[] } {
  const next = [...existing];
  const errors: string[] = [];
  let total = next.reduce((sum, file) => sum + file.size, 0);

  for (const file of incoming) {
    if (!file.name.toLowerCase().endsWith('.sql')) {
      errors.push(`“${file.name}” is not a .sql file. Only .sql migration files are accepted.`);
      continue;
    }
    if (next.some((item) => item.name === file.name)) {
      errors.push(`“${file.name}” is already selected. File names must stay unique for provenance.`);
      continue;
    }
    if (file.size > SQL_IMPORT_LIMITS.maxFileBytes) {
      errors.push(
        `“${file.name}” is ${formatBytes(file.size)}. Each file must be ${
          SQL_IMPORT_LIMITS.maxFileBytes / 1024
        } KB or smaller.`,
      );
      continue;
    }
    if (next.length >= SQL_IMPORT_LIMITS.maxFiles) {
      errors.push(`At most ${SQL_IMPORT_LIMITS.maxFiles} files can be imported at once.`);
      continue;
    }
    if (total + file.size > SQL_IMPORT_LIMITS.maxTotalBytes) {
      errors.push(
        `Adding “${file.name}” would exceed the combined ${
          SQL_IMPORT_LIMITS.maxTotalBytes / (1024 * 1024)
        } MB limit.`,
      );
      continue;
    }
    next.push(file);
    total += file.size;
  }

  return { next, errors };
}

export function ImportMigrations() {
  useDocumentTitle('Import migrations');
  const { createImportedProject } = useDemo();
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<File[]>([]);
  const [selectionErrors, setSelectionErrors] = useState<string[]>([]);
  const [result, setResult] = useState<ParseMigrationResult | null>(null);
  const [reading, setReading] = useState(false);
  const [name, setName] = useState('');

  const analyse = async (files: File[] = selected) => {
    if (files.length === 0) {
      setSelectionErrors(['Choose at least one .sql migration file to analyse.']);
      return;
    }
    setReading(true);
    setSelectionErrors([]);
    try {
      const inputs: MigrationFileInput[] = await Promise.all(
        files.map(async (file) => ({
          name: file.name,
          size: file.size,
          text: await file.text(),
        })),
      );
      setResult(parseMigrationFiles(inputs));
    } catch {
      setResult(null);
      setSelectionErrors(['One or more files could not be read by this browser.']);
    } finally {
      setReading(false);
    }
  };

  const addFiles = (files: File[]) => {
    const { next, errors } = validateFiles(selected, files);
    setSelected(next);
    setSelectionErrors(errors);
    setResult(null);
  };

  const onPick = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length > 0) addFiles(files);
  };

  const removeFile = (fileName: string) => {
    setSelected((current) => current.filter((file) => file.name !== fileName));
    setResult(null);
    setSelectionErrors([]);
  };

  const clearAll = () => {
    setSelected([]);
    setSelectionErrors([]);
    setResult(null);
    setName('');
    if (inputRef.current) inputRef.current.value = '';
  };

  const loadExample = () => {
    const files = buildExampleFiles();
    setSelected(files);
    setSelectionErrors([]);
    setName('Example orders import');
    void analyse(files);
  };

  const loadVulnerableExample = () => {
    const files = buildVulnerableExampleFiles();
    setSelected(files);
    setSelectionErrors([]);
    setName('Notely sample (deliberately vulnerable)');
    void analyse(files);
  };

  const save = () => {
    if (!result?.inventory) return;
    const fallback = selected[0]?.name.replace(/\.sql$/i, '') ?? 'policy set';
    const created = createImportedProject(result.inventory, name.trim() || `Imported ${fallback}`);
    pushToast(
      `Static inventory saved locally. ${pluralize(
        result.inventory.stats.tables,
        'table',
      )} parsed; no policy was executed.`,
      'success',
    );
    navigate(`/app/inventory/${created.project.id}`);
  };

  const inventory = result?.inventory ?? null;
  const totalBytes = selected.reduce((sum, file) => sum + file.size, 0);

  return (
    <div className="page">
      <PageHeader
        eyebrow="Static policy import"
        title={
          <>
            Read the migrations, <em className="serif-italic">not the database.</em>
          </>
        }
        description="Import PostgreSQL or Supabase migration files to inventory tables, explicit RLS state and policies. Files are parsed as text in this browser; nothing is uploaded or executed."
        meta={
          <>
            <StaticTag />
            <span>Local text parsing only</span>
            <span>No SQL execution</span>
            <span>No database connection</span>
          </>
        }
        actions={
          <>
            <Link to="/app/inventory" className="btn btn--ghost btn--md">
              Saved inventories
            </Link>
            <Button variant="secondary" icon="spark" onClick={loadExample}>
              Use example files
            </Button>
            <Button variant="secondary" icon="alert" onClick={loadVulnerableExample}>
              Try a vulnerable sample
            </Button>
          </>
        }
      />

      <div className="callout import-privacy">
        <Icon name="lock" size={20} />
        <div>
          <h3>Private by construction</h3>
          <p>
            Selected files are read with the browser File API and parsed by a small local
            rule-based parser. They are never uploaded, executed, sent to an AI service or written
            to a database. Only the parsed inventory metadata is saved — raw SQL text is discarded
            when you leave this page.
          </p>
        </div>
      </div>

      <section className="panel" aria-labelledby="import-files-heading">
        <div className="panel__head panel__head--split">
          <div>
            <p className="eyebrow">01 · Source files</p>
            <h2 className="panel__title" id="import-files-heading">
              Migration set
            </h2>
            <p className="panel__description">
              Up to {SQL_IMPORT_LIMITS.maxFiles} .sql files,{' '}
              {SQL_IMPORT_LIMITS.maxFileBytes / 1024} KB per file and{' '}
              {SQL_IMPORT_LIMITS.maxTotalBytes / (1024 * 1024)} MB in total.
            </p>
          </div>
          <div className="import-actions">
            {selected.length > 0 ? (
              <Button variant="quiet" size="sm" onClick={clearAll}>
                Clear
              </Button>
            ) : null}
            <Button
              variant="secondary"
              size="sm"
              icon="search"
              onClick={() => void analyse()}
              disabled={selected.length === 0 || reading}
            >
              {reading ? 'Reading files…' : 'Analyse files'}
            </Button>
          </div>
        </div>

        <label className="import-drop">
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".sql,text/plain"
            onChange={onPick}
            className="sr-only"
          />
          <span className="import-drop__icon" aria-hidden="true">
            <Icon name="file" size={22} />
          </span>
          <span className="import-drop__copy">
            <strong>Choose one or more .sql files</strong>
            <small>
              They stay in this browser tab. Multi-statement migrations, comments, quoted
              identifiers and dollar-quoted bodies are supported.
            </small>
          </span>
          <span className="import-drop__cta">Browse files</span>
        </label>

        {selectionErrors.length > 0 ? (
          <div className="form-error-summary import-errors" role="alert">
            <Icon name="alert" size={18} />
            <div>
              <strong>Some files were not accepted</strong>
              <ul>
                {selectionErrors.map((error) => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
            </div>
          </div>
        ) : null}

        {selected.length === 0 ? (
          <EmptyState
            compact
            icon="database"
            title="No migration files selected"
            description="Choose files from disk, or load the fictional example to see how the static inventory works."
          />
        ) : (
          <ul className="import-file-list">
            {selected.map((file) => (
              <li key={file.name}>
                <span className="import-file-list__icon" aria-hidden="true">
                  <Icon name="file" size={17} />
                </span>
                <span className="import-file-list__main">
                  <span className="mono">{file.name}</span>
                  <span className="muted small">{formatBytes(file.size)}</span>
                </span>
                <Button
                  variant="quiet"
                  size="sm"
                  aria-label={`Remove ${file.name}`}
                  onClick={() => { removeFile(file.name); }}
                >
                  <Icon name="x" size={15} />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <p className="import-limit-row">
          <span className="mono">
            {selected.length}/{SQL_IMPORT_LIMITS.maxFiles} files · {formatBytes(totalBytes)} of{' '}
            {SQL_IMPORT_LIMITS.maxTotalBytes / (1024 * 1024)} MB
          </span>
          <span>Extensions are validated before reading; binary or oversized files are rejected.</span>
        </p>
      </section>

      {result?.errors.length ? (
        <section className="panel import-error-panel" aria-labelledby="import-errors-heading">
          <div className="form-error-summary" role="alert">
            <Icon name="alert" size={18} />
            <div>
              <strong id="import-errors-heading">These files could not be analysed</strong>
              <ul>
                {result.errors.map((error) => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
              <p>Nothing was saved. Adjust the files and analyse again.</p>
            </div>
          </div>
        </section>
      ) : null}

      {inventory ? (
        <>
          <section className="panel import-preview" aria-labelledby="import-preview-heading">
            <div className="panel__head panel__head--split">
              <div>
                <p className="eyebrow">02 · Static preview</p>
                <h2 className="panel__title" id="import-preview-heading">
                  What the supplied files declare
                </h2>
                <p className="panel__description">
                  Parsed {formatDateTime(inventory.importedAt)}. This is a conservative static
                  inventory. It does not prove runtime behaviour, and a missing statement may mean
                  the migration set is incomplete.
                </p>
              </div>
              <StaticTag label="PARSED LOCALLY" />
            </div>

            <div className="import-stats">
              <div>
                <span>Files</span>
                <strong>{inventory.files.length}</strong>
                <small>{pluralize(inventory.stats.totalStatements, 'statement')}</small>
              </div>
              <div>
                <span>Tables</span>
                <strong>{inventory.stats.tables}</strong>
                <small>
                  {inventory.stats.incompleteTables > 0
                    ? `${inventory.stats.incompleteTables} not defined here`
                    : 'all declared in files'}
                </small>
              </div>
              <div>
                <span>Policies</span>
                <strong>{inventory.stats.policies}</strong>
                <small>active after ordered ALTER/DROP</small>
              </div>
              <div className={inventory.stats.needsReview ? 'is-attention' : undefined}>
                <span>Needs review</span>
                <strong>{inventory.stats.needsReview}</strong>
                <small>unsupported or incomplete</small>
              </div>
            </div>

            {inventory.warnings.length > 0 ? (
              <div className="callout callout--review import-warnings">
                <Icon name="alert" size={18} />
                <div>
                  <strong>{pluralize(inventory.warnings.length, 'parse warning')}</strong>
                  <ul>
                    {inventory.warnings.slice(0, 12).map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                  {inventory.warnings.length > 12 ? (
                    <p>+ {inventory.warnings.length - 12} more in the full inventory.</p>
                  ) : null}
                </div>
              </div>
            ) : null}

            <div className="schema-map import-preview-tables">
              {inventory.tables.map((table) => (
                <details className="schema-table" key={`${table.schema}.${table.name}`}>
                  <summary>
                    <span className="schema-table__glyph" aria-hidden="true">
                      <Icon name="database" size={16} />
                    </span>
                    <span className="schema-table__name mono">{table.displayName}</span>
                    <span className="schema-table__tags">
                      <RlsBadge state={table.rls} />
                      {!table.definedInFiles ? (
                        <span className="chip chip--warn">Table not defined in files</span>
                      ) : null}
                      <span className="chip chip--muted">
                        {pluralize(table.policies.length, 'policy', 'policies')}
                      </span>
                      <span className="chip chip--muted">
                        {pluralize(table.columns.length, 'column')}
                      </span>
                    </span>
                    <Icon name="chevron-down" size={16} className="schema-table__chevron" />
                  </summary>
                  <div className="schema-table__body">
                    {table.policies.length === 0 ? (
                      <p className="schema-table__note">No policies found in the supplied files.</p>
                    ) : (
                      <ul className="import-policy-list">
                        {table.policies.map((policy) => (
                          <li key={policy.id}>
                            <span className="mono">{policy.name}</span>
                            <span className="chip chip--muted">{policy.command}</span>
                            <span className="muted small">{policy.roles.join(', ')}</span>
                            <span className="import-policy-list__loc mono">
                              {policy.location.file}:{policy.location.line}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </details>
              ))}
            </div>
          </section>

          <section className="panel import-save" aria-labelledby="import-save-heading">
            <div>
              <p className="eyebrow">03 · Keep the metadata</p>
              <h2 className="panel__title" id="import-save-heading">
                Save this inventory locally
              </h2>
              <p className="panel__description">
                Saves tables, RLS state, policies, source locations and parse warnings to this
                browser’s local storage. Raw SQL is not stored. You can delete the inventory later
                from its detail page or reset the demo in Settings.
              </p>
            </div>
            <div className="import-save__form">
              <div className="field">
                <label htmlFor="import-name">Inventory name</label>
                <input
                  id="import-name"
                  value={name}
                  onChange={(event) => { setName(event.target.value); }}
                  placeholder="e.g. Billing migrations · Nov review"
                />
                <p className="field-hint">Local label only; it is not sent anywhere.</p>
              </div>
              <Button icon="check" onClick={save}>
                Save static inventory
              </Button>
            </div>
          </section>
        </>
      ) : null}

      <div className="callout callout--quiet">
        <Icon name="info" size={18} />
        <p>
          Static analysis only. No database connection, SQL execution, authentication, AI call or
          payment exists in this flow. Unsupported statements stay visible as “needs review” rather
          than being guessed.
        </p>
      </div>
    </div>
  );
}
