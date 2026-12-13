import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { Icon } from '../components/ui/Icon';
import { PageHeader } from '../components/ui/PageHeader';
import { StaticTag } from '../components/ui/StatusPill';
import { IDENTITIES, IDENTITY_BY_ID } from '../data/fixtures';
import { cx } from '../lib/cx';
import { downloadText } from '../lib/download';
import { formatDateTime } from '../lib/format';
import { generateTestPack, DOCS_VERIFIED_ON, PGTAP_VERSION, SUPABASE_CLI_VERSION, type TestPackFile, type TestPackResult } from '../lib/pgtap';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { useDemo } from '../state/DemoStore';
import { useToast } from '../state/ToastProvider';

type PreviewTab = 'sql' | 'readme';

function fileName(path: string): string {
  return path.split('/').pop() ?? path;
}

function downloadFile(file: TestPackFile, pushToast: (message: string, tone?: 'info' | 'success' | 'error') => void) {
  downloadText(fileName(file.name), file.contents, 'text/plain;charset=utf-8');
  pushToast(`${fileName(file.name)} downloaded. Nothing was executed.`, 'success');
}

function PackStats({ pack, checks }: { pack: TestPackResult; checks: number }) {
  const items = [
    { label: 'Suite checks', value: checks, hint: 'Every scenario in this suite' },
    { label: 'Assertions', value: pack.assertions, hint: 'One pgTAP assertion each' },
    { label: 'Cannot generate', value: pack.excluded.length, hint: 'Shown with a reason' },
    { label: 'Files', value: pack.status === 'generated' ? 2 : 1, hint: 'SQL when available + README' },
  ];
  return (
    <div className="import-stats test-pack__stats">
      {items.map((item) => (
        <div key={item.label} className={item.label === 'Cannot generate' && item.value > 0 ? 'is-attention' : undefined}>
          <span>{item.label}</span>
          <strong>{item.value}</strong>
          <small>{item.hint}</small>
        </div>
      ))}
    </div>
  );
}

export function TestPack() {
  useDocumentTitle('pgTAP test pack');
  const { state, activeProject, setActiveProject } = useDemo();
  const { pushToast } = useToast();

  const importedProjects = state.projects.filter(
    (project) => project.template === 'imported' && project.importedInventory,
  );
  const [projectChoice, setProjectChoice] = useState('');
  const project =
    importedProjects.find((item) => item.id === projectChoice) ??
    importedProjects.find((item) => item.id === activeProject?.id) ??
    importedProjects.at(0);

  const suites = project ? state.suites.filter((suite) => suite.projectId === project.id) : [];
  const [suiteChoice, setSuiteChoice] = useState('');
  const suite = suites.find((item) => item.id === suiteChoice) ?? suites.at(0);
  const suiteScenarios = useMemo(
    () => (suite ? state.scenarios.filter((scenario) => scenario.suiteId === suite.id) : []),
    [state.scenarios, suite],
  );

  // Always the whole suite: Evidence import recomputes this exact pack to bind
  // its SHA-256, so a partial selection here could never be matched there.
  const pack = useMemo(
    () =>
      project && suite
        ? generateTestPack({
            project,
            suite,
            identities: IDENTITIES,
            scenarios: suiteScenarios,
            scenarioIds: suiteScenarios.map((scenario) => scenario.id),
          })
        : null,
    [project, suite, suiteScenarios],
  );

  const [tab, setTab] = useState<PreviewTab>('sql');
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');

  const generatedById = useMemo(
    () => new Map(pack?.generated.map((item) => [item.scenarioId, item]) ?? []),
    [pack],
  );
  const excludedById = useMemo(
    () => new Map(pack?.excluded.map((item) => [item.scenarioId, item]) ?? []),
    [pack],
  );

  const activeFile = tab === 'sql' ? pack?.sqlFile ?? null : pack?.readme ?? null;

  const copyPreview = async () => {
    if (!activeFile) return;
    try {
      await navigator.clipboard.writeText(activeFile.contents);
      setCopyState('copied');
      pushToast(`${fileName(activeFile.name)} copied. Save it under supabase/tests/.`, 'success');
    } catch {
      setCopyState('failed');
      pushToast('Clipboard access is unavailable in this browser. Nothing was copied.', 'error');
    }
  };

  if (importedProjects.length === 0) {
    return (
      <div className="page">
        <PageHeader
          eyebrow="Local verification export"
          title={
            <>
              Generate a <em className="serif-italic">pgTAP test pack.</em>
            </>
          }
          description="Turn scenarios into reviewable SQL for a disposable local Supabase database. No database connection is opened by this studio."
        />
        <EmptyState
          icon="file"
          title="Import migration files first"
          description="A pgTAP pack needs the imported table, column, RLS and policy metadata. Import .sql files to create an inventory, then add checks in a suite."
          action={
            <Link className="btn btn--primary btn--md" to="/app/import">
              <Icon name="plus" size={17} />
              <span>Import migrations</span>
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="page test-pack-page">
      <PageHeader
        eyebrow="Local verification export"
        title={
          <>
            Generate a <em className="serif-italic">pgTAP test pack.</em>
          </>
        }
        description="Static export only. The generated SQL targets a disposable local Supabase database, is clearly marked unexecuted, and never mixes with simulated demo runs."
        meta={
          <>
            <StaticTag label="STATIC EXPORT" />
            <span className="chip chip--warn">UNEXECUTED</span>
            <span className="small muted">
              Supabase CLI {SUPABASE_CLI_VERSION} · pgTAP {PGTAP_VERSION} · verified{' '}
              {DOCS_VERIFIED_ON}
            </span>
          </>
        }
        actions={
          pack ? (
            <>
              <Button
                variant="secondary"
                icon="download"
                disabled={!pack.sqlFile}
                onClick={() => {
                  if (pack.sqlFile) downloadFile(pack.sqlFile, pushToast);
                }}
              >
                Download SQL
              </Button>
              <Button
                variant="primary"
                icon="download"
                onClick={() => {
                  downloadFile(pack.readme, pushToast);
                }}
              >
                Download README
              </Button>
            </>
          ) : undefined
        }
      />

      <div className="callout callout--quiet import-static-note test-pack__notice">
        <Icon name="shield" size={18} />
        <div>
          <h3>Nothing here has been executed.</h3>
          <p>
            Downloads and previews are text only. RLSpect Studio does not connect to a database,
            does not run the generated SQL, and does not record pgTAP output. Run the files
            locally with <span className="mono">supabase test db</span> against a disposable local
            database. A generated test is not evidence until you record its actual result.
          </p>
        </div>
      </div>

      <section className="panel test-pack__controls" aria-label="Test pack selection">
        <label className="field">
          <span>Imported project</span>
          <select
            value={project?.id ?? ''}
            onChange={(event) => {
              const next = event.target.value;
              setProjectChoice(next);
              setSuiteChoice('');
              setCopyState('idle');
              setActiveProject(next);
            }}
          >
            {importedProjects.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Test suite</span>
          <select
            value={suite?.id ?? ''}
            onChange={(event) => {
              setSuiteChoice(event.target.value);
              setCopyState('idle');
            }}
            disabled={suites.length === 0}
          >
            {suites.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <div className="test-pack__controls-meta">
          <span className="mono">inventory {project?.importedInventory?.version === 2 ? 'v2' : 'outdated'}</span>
          <span className="muted small">
            {project?.importedInventory
              ? `imported ${formatDateTime(project.importedInventory.importedAt)}`
              : 'No inventory'}
          </span>
        </div>
      </section>

      {!project ? null : !project.importedInventory ? (
        <EmptyState
          icon="file"
          title="This project has no static inventory"
          description="Re-import its migration files to capture columns, keys and policies before generating tests."
          action={
            <Link className="btn btn--primary btn--md" to="/app/import">
              <Icon name="file" size={17} />
              <span>Import migrations</span>
            </Link>
          }
        />
      ) : !suite ? (
        <EmptyState
          icon="layers"
          title="This project has no test suite"
          description="Create a suite for the imported project, then add expected-access checks to it."
          action={
            <Link className="btn btn--primary btn--md" to="/app/suites">
              <Icon name="layers" size={17} />
              <span>Open test suites</span>
            </Link>
          }
        />
      ) : suiteScenarios.length === 0 ? (
        <EmptyState
          icon="plus"
          title="No checks in this suite yet"
          description="Add expected access checks for the imported tables. The generator will only emit checks whose owner column, key and fixture values can be proven from the import."
          action={
            <Link
              className="btn btn--primary btn--md"
              to="/app/scenarios/new"
              onClick={() => { setActiveProject(project.id); }}
            >
              <Icon name="plus" size={17} />
              <span>Add a check</span>
            </Link>
          }
        />
      ) : (
        <>
          {pack ? <PackStats pack={pack} checks={suiteScenarios.length} /> : null}

          <div className="test-pack__selection-bar">
            <div>
              <p className="eyebrow mono">Suite checks</p>
              <p className="small muted">
                The pack covers every check in the suite, re-checked against the import. Unsupported
                checks stay visible with a cannot-generate reason instead of being silently dropped.
              </p>
            </div>
            <div className="test-pack__selection-actions">
              <Link
                className="btn btn--ghost btn--sm"
                to="/app/scenarios/new"
                onClick={() => { setActiveProject(project.id); }}
              >
                <Icon name="plus" size={15} />
                <span>Add check</span>
              </Link>
            </div>
          </div>

          <div className="table-scroll test-pack__scenario-table" role="region" aria-label="Scrollable table" tabIndex={0}>
            <table className="data">
              <caption className="sr-only">Scenario eligibility for the pgTAP export</caption>
              <thead>
                <tr>
                  <th scope="col">Scenario</th>
                  <th scope="col">Table</th>
                  <th scope="col">Operation</th>
                  <th scope="col">Identity</th>
                  <th scope="col">Expectation</th>
                  <th scope="col">Export decision</th>
                </tr>
              </thead>
              <tbody>
                {suiteScenarios.map((scenario) => {
                  const decision = generatedById.get(scenario.id);
                  const excluded = excludedById.get(scenario.id);
                  const identity = IDENTITY_BY_ID[scenario.identityId];
                  return (
                    <tr key={scenario.id}>
                      <td className="mono test-pack__scenario-id" title={scenario.id}>
                        {scenario.id}
                      </td>
                      <td className="mono">{scenario.table}</td>
                      <td>
                        <span className="chip chip--muted">{scenario.operation}</span>
                      </td>
                      <td>
                        <span title={identity?.note}>{identity?.shortLabel ?? scenario.identityId}</span>
                      </td>
                      <td>
                        <span className={cx('chip', scenario.expected === 'allow' ? 'chip--good' : 'chip--warn')}>
                          {scenario.expected}
                        </span>
                      </td>
                      <td>
                        {decision ? (
                          <span className="chip chip--good">Generated</span>
                        ) : excluded ? (
                          <div className="test-pack__reason">
                            <span className="chip chip--warn">Cannot generate safely</span>
                            <span>{excluded.reason}</span>
                            <code className="mono">{excluded.code}</code>
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {pack ? (
            <section className="panel test-pack__preview" aria-label="Generated files">
              <div className="test-pack__preview-head">
                <div className="test-pack__tabs" role="tablist" aria-label="Preview file">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'sql'}
                    className={cx('test-pack__tab', tab === 'sql' && 'is-active')}
                    onClick={() => { setTab('sql'); }}
                  >
                    SQL test file
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'readme'}
                    className={cx('test-pack__tab', tab === 'readme' && 'is-active')}
                    onClick={() => { setTab('readme'); }}
                  >
                    README
                  </button>
                </div>
                <div className="test-pack__preview-meta">
                  {activeFile ? <span className="mono test-pack__path">{activeFile.name}</span> : null}
                  {pack.status === 'generated' ? <span className="chip chip--warn">UNEXECUTED</span> : null}
                  <Button
                    variant="quiet"
                    size="sm"
                    icon="copy"
                    onClick={() => { void copyPreview(); }}
                    disabled={!activeFile}
                  >
                    {copyState === 'copied' ? 'Copied' : copyState === 'failed' ? 'Copy failed' : 'Copy'}
                  </Button>
                  {activeFile ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      icon="download"
                      onClick={() => { downloadFile(activeFile, pushToast); }}
                    >
                      Download
                    </Button>
                  ) : null}
                </div>
              </div>

              {tab === 'sql' && !pack.sqlFile ? (
                <EmptyState
                  compact
                  icon="shield"
                  title="No scenario can be generated safely"
                  description="Review the cannot-generate reasons above. The README still lists the identities, exclusions and rollback behaviour."
                />
              ) : activeFile ? (
                // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- scrollable code must be keyboard-focusable (WCAG 2.1.1)
                <pre className="test-pack__code" tabIndex={0} aria-label={`${tab} preview`}>
                  {activeFile.contents}
                </pre>
              ) : null}

              <p className="test-pack__footnote">
                Generated SQL remains unexecuted. To record evidence, run the pack locally and import
                its TAP output on the <Link to="/app/evidence">Execution evidence</Link> page.
              </p>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
