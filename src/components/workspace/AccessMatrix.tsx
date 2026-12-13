import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { IDENTITY_BY_ID, IDENTITIES, IDENTITY_KINDS } from '../../data/fixtures';
import {
  cellStateForScenario,
  classifyScenario,
  evidenceLabels,
  matrixStateLabels,
  observedLabels,
  outcomeLabels,
} from '../../lib/classify';
import { cx } from '../../lib/cx';
import type {
  MatrixCellState,
  Operation,
  Outcome,
  Scenario,
  TableDefinition,
} from '../../lib/types';
import { useDemo } from '../../state/DemoStore';
import { useToast } from '../../state/ToastProvider';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { Icon } from '../ui/Icon';
import { DemoTag } from '../ui/StatusPill';
import { PrivilegedNote } from '../ui/StatusPill';

interface Props {
  scenarios: Scenario[];
  tables: TableDefinition[];
  schema: string;
  initialCellId?: string | null;
  scopeLabel: string;
}

interface MatrixRow {
  table: string;
  operation: Operation;
  scenarios: Partial<Record<string, Scenario>>;
}

const operationOrder: Operation[] = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'];

function cellIcon(state: MatrixCellState) {
  if (state === 'allowed') return <Icon name="check" size={13} />;
  if (state === 'denied') return <Icon name="minus" size={13} />;
  if (state === 'mismatch') return <Icon name="alert" size={13} />;
  if (state === 'review') return <Icon name="eye" size={13} />;
  if (state === 'privileged') return <Icon name="lock" size={12} />;
  return <span className="matrix-cell__dot" />;
}

function outcomeFor(scenario: Scenario): Outcome {
  return classifyScenario({
    identityKind: IDENTITY_KINDS[scenario.identityId] ?? 'authenticated',
    expected: scenario.expected,
    actual: scenario.actual,
    evidence: scenario.evidence,
  });
}

export function AccessMatrix({
  scenarios,
  tables,
  schema,
  initialCellId,
  scopeLabel,
}: Props) {
  const { toggleFlag } = useDemo();
  const { pushToast } = useToast();
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    if (initialCellId && scenarios.some((scenario) => scenario.id === initialCellId)) {
      return initialCellId;
    }
    return null;
  });
  const [searchTerm, setSearchTerm] = useState('');
  const [operation, setOperation] = useState<'ALL' | Operation>('ALL');
  const [attentionOnly, setAttentionOnly] = useState(false);

  const selected = scenarios.find((scenario) => scenario.id === selectedId) ?? null;
  const selectedState = selected
    ? cellStateForScenario(outcomeFor(selected), selected.expected)
    : null;

  const summary = useMemo(() => {
    const counts = { pass: 0, fail: 0, review: 0, notTested: 0, privileged: 0 };
    for (const scenario of scenarios) {
      const outcome = outcomeFor(scenario);
      if (outcome === 'pass') counts.pass += 1;
      else if (outcome === 'fail') counts.fail += 1;
      else if (outcome === 'review') counts.review += 1;
      else if (outcome === 'not-tested') counts.notTested += 1;
      else counts.privileged += 1;
    }
    return counts;
  }, [scenarios]);

  const filtered = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return scenarios.filter((scenario) => {
      const identity = IDENTITY_BY_ID[scenario.identityId];
      const matchesQuery =
        !query ||
        scenario.table.toLowerCase().includes(query) ||
        scenario.operation.toLowerCase().includes(query) ||
        (identity !== undefined &&
          (identity.label.toLowerCase().includes(query) || identity.shortLabel.toLowerCase().includes(query)));
      const matchesOperation = operation === 'ALL' || scenario.operation === operation;
      const outcome = outcomeFor(scenario);
      const matchesAttention =
        !attentionOnly || outcome === 'review' || outcome === 'fail' || outcome === 'not-tested';
      return matchesQuery && matchesOperation && matchesAttention;
    });
  }, [scenarios, searchTerm, operation, attentionOnly]);

  const rows = useMemo<MatrixRow[]>(() => {
    const byKey = new Map<string, MatrixRow>();
    for (const scenario of filtered) {
      const key = `${scenario.table}::${scenario.operation}`;
      const row = byKey.get(key) ?? {
        table: scenario.table,
        operation: scenario.operation,
        scenarios: {},
      };
      row.scenarios[scenario.identityId] = scenario;
      byKey.set(key, row);
    }
    const tableIndex = (name: string) => {
      const index = tables.findIndex((table) => table.name === name);
      return index === -1 ? 999 : index;
    };
    return Array.from(byKey.values()).sort((a, b) => {
      const tableDelta = tableIndex(a.table) - tableIndex(b.table);
      if (tableDelta !== 0) return tableDelta;
      return operationOrder.indexOf(a.operation) - operationOrder.indexOf(b.operation);
    });
  }, [filtered, tables]);

  const groupedRows = useMemo(() => {
    const groups: Array<{ table: string; rows: MatrixRow[] }> = [];
    for (const row of rows) {
      const group = groups.find((candidate) => candidate.table === row.table);
      if (group) group.rows.push(row);
      else groups.push({ table: row.table, rows: [row] });
    }
    return groups;
  }, [rows]);

  const clearFilters = () => {
    setSearchTerm('');
    setOperation('ALL');
    setAttentionOnly(false);
  };

  const copyCase = async () => {
    if (!selected) return;
    const identity = IDENTITY_BY_ID[selected.identityId];
    const outcome = outcomeFor(selected);
    const text = [
      `RLSpect Studio — DEMO evidence case`,
      `${selected.table} · ${selected.operation} · ${identity?.label ?? selected.identityId}`,
      `Expected: ${selected.expected}`,
      `Simulated observed: ${observedLabels[selected.actual]}`,
      `Test outcome: ${outcomeLabels[outcome]}`,
      `Evidence: ${evidenceLabels[selected.evidence]}`,
      `Scenario: ${selected.id}`,
      ``,
      `Rationale: ${selected.rationale}`,
      `Evidence notes: ${selected.evidenceNotes}`,
      ``,
      `Fictional local demo data. No database was queried. Not a security certification.`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      pushToast('Demo case summary copied to the clipboard.', 'success');
    } catch {
      pushToast('Clipboard access is unavailable in this browser.', 'error');
    }
  };

  if (scenarios.length === 0) {
    return (
      <EmptyState
        icon="grid"
        title="No checks in this view yet"
        description="Compose a scenario with a table, identity, operation and expected permission. The matrix will fill itself from local demo checks."
        action={
          <Link className="btn btn--primary btn--md" to="/app/scenarios/new">
            Compose a scenario
            <Icon name="arrow-right" size={15} />
          </Link>
        }
      />
    );
  }

  return (
    <div className="matrix-block">
      <div className="matrix-summary">
        <div className="matrix-summary__lead">
          <span className="mono">Expected vs simulated observation</span>
          <span className="demo-inline">
            <DemoTag /> {scopeLabel}
          </span>
        </div>
        <div className="matrix-summary__stats">
          <span>
            <b>{scenarios.length}</b> checks
          </span>
          <span className="matrix-summary__pass">
            <b>{summary.pass}</b> agree
          </span>
          <span className="matrix-summary__review">
            <b>{summary.review}</b> review
          </span>
          <span className="matrix-summary__fail">
            <b>{summary.fail}</b> mismatch
          </span>
          <span>
            <b>{summary.notTested}</b> not tested
          </span>
          <span className="matrix-summary__privileged">
            <b>{summary.privileged}</b> privileged · excluded
          </span>
        </div>
      </div>

      <div className="matrix-toolbar">
        <div className="search-field">
          <Icon name="search" size={15} />
          <label className="sr-only" htmlFor="matrix-search">
            Search the access matrix
          </label>
          <input
            id="matrix-search"
            type="search"
            placeholder="Find a table or identity…"
            value={searchTerm}
            onChange={(event) => { setSearchTerm(event.target.value); }}
          />
        </div>
        <label className="inline-select">
          <span>Operation</span>
          <select
            value={operation}
            onChange={(event) => { setOperation(event.target.value as 'ALL' | Operation); }}
          >
            <option value="ALL">All operations</option>
            {operationOrder.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <label className="toggle-line">
          <input
            type="checkbox"
            checked={attentionOnly}
            onChange={(event) => { setAttentionOnly(event.target.checked); }}
          />
          Needs attention only
        </label>
        <span className="matrix-toolbar__count mono">
          {filtered.length} / {scenarios.length}
        </span>
      </div>

      <div className="matrix-layout">
        <div className="matrix-table-wrap">
          {rows.length === 0 ? (
            <EmptyState
              compact
              icon="search"
              title="No matching checks"
              description="Try a different identity, operation or table. Filters only apply to this local demo suite."
              action={
                <Button variant="secondary" size="sm" onClick={clearFilters}>
                  Clear filters
                </Button>
              }
            />
          ) : (
            <table className="matrix-table">
              <caption className="sr-only">
                Access matrix for {scopeLabel}. Rows are table operations; columns are demo
                identities. Each button opens expected access, simulated observation and evidence.
              </caption>
              <thead>
                <tr>
                  <th scope="col" className="matrix-table__corner">
                    table · operation
                  </th>
                  {IDENTITIES.map((identity) => (
                    <th scope="col" key={identity.id} title={identity.note}>
                      <span className="matrix-id">
                        <span
                          className={cx(
                            'matrix-id__monogram',
                            identity.kind === 'privileged' && 'matrix-id__monogram--priv',
                          )}
                        >
                          {identity.monogram}
                        </span>
                        <span>
                          {identity.shortLabel}
                          {identity.kind === 'privileged' ? (
                            <small>bypasses RLS</small>
                          ) : null}
                        </span>
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {groupedRows.map((group) => {
                  const definition = tables.find((table) => table.name === group.table);
                  return (
                    <MatrixGroup
                      key={group.table}
                      group={group}
                      schema={schema}
                      definition={definition}
                      selectedId={selectedId}
                      onSelect={setSelectedId}
                    />
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <aside className="matrix-detail" aria-label="Selected evidence detail">
          {selected ? (
            <>
              <div className="matrix-detail__head">
                <div>
                  <p className="eyebrow">Evidence detail</p>
                  <h3 className="mono">
                    {selected.table} · {selected.operation}
                  </h3>
                </div>
                <DemoTag />
              </div>

              <div className="matrix-detail__identity">
                <span className="matrix-id__monogram">
                  {IDENTITY_BY_ID[selected.identityId]?.monogram ?? '??'}
                </span>
                <div>
                  <strong>{IDENTITY_BY_ID[selected.identityId]?.label ?? selected.identityId}</strong>
                  <span>{IDENTITY_BY_ID[selected.identityId]?.note}</span>
                </div>
              </div>

              {selected.identityId === 'service-role' ? (
                <div className="callout callout--privileged">
                  <Icon name="lock" size={16} />
                  <div>
                    <strong>Privileged access, not a user result.</strong> The service role
                    bypasses RLS. This check is shown for context and excluded from agreement
                    counts.
                  </div>
                </div>
              ) : null}

              <div className="matrix-detail__compare">
                <div>
                  <span className="matrix-detail__label">Expected</span>
                  <span
                    className={cx(
                      'matrix-detail__result',
                      selected.expected === 'allow'
                        ? 'matrix-detail__result--allow'
                        : 'matrix-detail__result--deny',
                    )}
                  >
                    {selected.expected === 'allow' ? 'Allow' : 'Deny'}
                  </span>
                  <span className="matrix-detail__sub">Recorded intent</span>
                </div>
                <div className="matrix-detail__arrow" aria-hidden="true">
                  <Icon name="arrow-right" size={15} />
                </div>
                <div>
                  <span className="matrix-detail__label">Simulated observed</span>
                  <span className="matrix-detail__result">
                    {observedLabels[selected.actual]}
                  </span>
                  <span className="matrix-detail__sub">
                    {evidenceLabels[selected.evidence]} · {selected.origin === 'created' ? 'Created demo check' : 'Fixture check'}
                  </span>
                </div>
              </div>

              <div className="matrix-detail__outcome">
                <span className={`status-pill status-pill--${outcomeFor(selected)}`}>
                  <span className="status-pill__dot" aria-hidden="true" />
                  {outcomeLabels[outcomeFor(selected)]}
                </span>
                {selected.flagged ? (
                  <span className="chip chip--accent">
                    <Icon name="flag" size={11} /> Flagged
                  </span>
                ) : null}
              </div>

              {selectedState === 'mismatch' || selectedState === 'review' ? (
                <div className="callout callout--review">
                  <Icon name="alert" size={16} />
                  <div>
                    {selectedState === 'mismatch'
                      ? 'This is a mismatch between intent and observation — not proof of a vulnerability. A human still owns the conclusion.'
                      : 'The evidence is not strong enough for a verdict. Unknown or partial traces stay in review.'}
                  </div>
                </div>
              ) : null}

              <div className="matrix-detail__section">
                <span className="matrix-detail__label">Why this expectation</span>
                <p>{selected.rationale}</p>
              </div>
              <div className="matrix-detail__section matrix-detail__section--mono">
                <span className="matrix-detail__label">Evidence notes</span>
                <p>{selected.evidenceNotes}</p>
              </div>

              <div className="matrix-detail__actions">
                <Button
                  variant="secondary"
                  size="sm"
                  icon="flag"
                  onClick={() => {
                    toggleFlag(selected.id);
                    pushToast(
                      selected.flagged
                        ? 'Removed from the demo review queue.'
                        : 'Added to the demo review queue.',
                      'success',
                    );
                  }}
                >
                  {selected.flagged ? 'Remove review flag' : 'Flag for review'}
                </Button>
                <Button variant="ghost" size="sm" icon="copy" onClick={() => { void copyCase(); }}>
                  Copy case
                </Button>
              </div>

              <div className="matrix-detail__foot">
                <span className="mono">scenario {selected.id}</span>
                <Link
                  className="link-arrow"
                  to={`/app/suites/${selected.suiteId}?tab=scenarios`}
                >
                  Open suite
                  <Icon name="arrow-right" size={13} />
                </Link>
              </div>
            </>
          ) : (
            <div className="matrix-detail__empty">
              <span className="matrix-detail__empty-icon">
                <Icon name="grid" size={24} />
              </span>
              <h3>Inspect a policy cell</h3>
              <p>
                Choose any cell to separate expected permission from the simulated
                observation, read the rationale and see how strong the evidence is.
              </p>
              <ul>
                <li>
                  <span className="legend-chip legend-chip--allowed">Allow</span> intent was
                  allow and the trace agrees
                </li>
                <li>
                  <span className="legend-chip legend-chip--denied">Deny</span> intent was deny
                  and the trace agrees
                </li>
                <li>
                  <span className="legend-chip legend-chip--review">Review</span> evidence is
                  partial or unknown
                </li>
                <li>
                  <span className="legend-chip legend-chip--privileged">N/A</span> privileged,
                  never scored
                </li>
              </ul>
              <PrivilegedNote />
            </div>
          )}
        </aside>
      </div>

      <div className="matrix-legend" aria-label="Matrix legend">
        <span className="matrix-legend__title mono">Legend</span>
        {(
          [
            ['allowed', 'Allowed'],
            ['denied', 'Denied'],
            ['mismatch', 'Mismatch'],
            ['review', 'Review'],
            ['untested', 'Not tested'],
            ['privileged', 'Privileged N/A'],
          ] as Array<[MatrixCellState, string]>
        ).map(([state, label]) => (
          <span className="matrix-legend__item" key={state}>
            <i className={`matrix-legend__swatch matrix-legend__swatch--${state}`} />
            {label}
          </span>
        ))}
        <span className="matrix-legend__note">
          <Icon name="info" size={13} />
          A mismatch is a test signal, not a vulnerability finding. Service role is excluded
          from agreement.
        </span>
      </div>

      <div className="sr-only" aria-live="polite">
        {selected
          ? `${selected.table} ${selected.operation} for ${
              IDENTITY_BY_ID[selected.identityId]?.label
            }. Expected ${selected.expected}. Simulated observed ${selected.actual}. ${
              outcomeLabels[outcomeFor(selected)]
            }.`
          : ''}
      </div>
    </div>
  );
}

function MatrixGroup({
  group,
  schema,
  definition,
  selectedId,
  onSelect,
}: {
  group: { table: string; rows: MatrixRow[] };
  schema: string;
  definition: TableDefinition | undefined;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <>
      <tr className="matrix-group">
        <th colSpan={IDENTITIES.length + 1} scope="rowgroup">
          <span className="matrix-group__schema">{schema}.</span>
          <strong>{group.table}</strong>
          <span className="matrix-group__policies">
            {definition?.rlsEnabled ? 'RLS enabled' : 'RLS status unknown'}
            {definition ? ` · ${definition.policyCount} policies` : ''}
          </span>
          {definition?.note ? <span className="matrix-group__note">{definition.note}</span> : null}
        </th>
      </tr>
      {group.rows.map((row) => (
        <tr key={`${row.table}-${row.operation}`}>
          <th scope="row" className="matrix-table__rowhead">
            <span className="mono matrix-table__op">{row.operation}</span>
            <span className="matrix-table__rowtable">{row.table}</span>
          </th>
          {IDENTITIES.map((identity) => {
            const scenario = row.scenarios[identity.id];
            if (!scenario) {
              return (
                <td key={identity.id} className="matrix-table__cell">
                  <span className="matrix-cell matrix-cell--empty" aria-label="No check defined">
                    —
                  </span>
                </td>
              );
            }
            const outcome = outcomeFor(scenario);
            const state = cellStateForScenario(outcome, scenario.expected);
            return (
              <td key={identity.id} className="matrix-table__cell">
                <button
                  type="button"
                  className={cx(
                    'matrix-cell',
                    `matrix-cell--${state}`,
                    selectedId === scenario.id && 'is-selected',
                  )}
                  onClick={() => { onSelect(scenario.id); }}
                  aria-pressed={selectedId === scenario.id}
                  aria-label={`${row.table} ${row.operation} for ${identity.label}: ${
                    matrixStateLabels[state]
                  }. ${outcomeLabels[outcome]}. Inspect evidence.`}
                >
                  {cellIcon(state)}
                  <span>{matrixStateLabels[state]}</span>
                </button>
              </td>
            );
          })}
        </tr>
      ))}
      <tr className="matrix-spacer" aria-hidden="true">
        <td colSpan={IDENTITIES.length + 1} />
      </tr>
    </>
  );
}
