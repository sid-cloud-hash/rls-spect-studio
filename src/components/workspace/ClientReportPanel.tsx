import { useMemo, useState } from 'react';
import { Button } from '../ui/Button';
import { buildClientReportDocument, clientReportFileName } from '../../lib/clientReport';
import { downloadText } from '../../lib/download';
import { cx } from '../../lib/cx';
import { pluralize } from '../../lib/format';
import {
  FINDING_RULE_CODES,
  FINDING_SEVERITY_LABELS,
  FINDING_SEVERITY_ORDER,
  countBySeverity,
  findStaticRisks,
} from '../../lib/staticFindings';
import type { ImportedInventory } from '../../lib/types';
import { useToast } from '../../state/ToastProvider';

function localDate(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

/** Static review findings for one inventory, with a client-ready HTML report download. */
export function ClientReportPanel({ inventory, projectName }: { inventory: ImportedInventory; projectName: string }) {
  const { pushToast } = useToast();
  const findings = useMemo(() => findStaticRisks(inventory), [inventory]);
  const counts = countBySeverity(findings);
  const [clientName, setClientName] = useState(projectName);
  const [preparedBy, setPreparedBy] = useState('');

  const download = () => {
    const reportDate = localDate();
    const markup = buildClientReportDocument({ inventory, clientName, preparedBy, reportDate });
    downloadText(clientReportFileName(clientName, reportDate), markup, 'text/html;charset=utf-8');
    pushToast('Client report downloaded. Open it in a browser and print to PDF to send it.', 'success');
  };

  return (
    <section className="panel client-report" aria-labelledby="client-report-heading">
      <div className="panel__head panel__head--split">
        <div>
          <p className="eyebrow">Static review</p>
          <h2 className="panel__title panel__title--sm" id="client-report-heading">
            Findings and client report
          </h2>
          <p className="panel__description">
            Rules RLS-001 to RLS-007 check the declared policies for common Supabase mistakes. A
            finding is a reason to review a policy, not proof that data was exposed.
          </p>
        </div>
        <ul className="client-report__counts" aria-label="Findings by severity">
          {FINDING_SEVERITY_ORDER.map((severity) => (
            <li key={severity} className={`client-report__count client-report__count--${severity}`}>
              <strong>{counts[severity]}</strong>
              <span>{FINDING_SEVERITY_LABELS[severity]}</span>
            </li>
          ))}
        </ul>
      </div>

      {findings.length === 0 ? (
        <p className="muted small">
          No rule matched the supplied files. That does not show the policies are correct.
        </p>
      ) : (
        <ol className="client-report__list">
          {findings.map((finding) => (
            <li key={finding.id}>
              <span className={cx('client-report__sev', `client-report__sev--${finding.severity}`)}>
                {FINDING_SEVERITY_LABELS[finding.severity]}
              </span>
              <div>
                <p className="client-report__title">{finding.title}</p>
                <p className="muted small">
                  <span className="mono">{FINDING_RULE_CODES[finding.rule]}</span>
                  {finding.location ? (
                    <>
                      {' · '}
                      <span className="mono">
                        {finding.location.file}:{finding.location.line}
                      </span>
                    </>
                  ) : null}
                  {' · '}
                  {finding.fix}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}

      <div className="client-report__form">
        <div className="field">
          <label htmlFor="client-report-client">Client</label>
          <input
            id="client-report-client"
            value={clientName}
            maxLength={80}
            onChange={(event) => {
              setClientName(event.target.value);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="client-report-author">Prepared by</label>
          <input
            id="client-report-author"
            value={preparedBy}
            maxLength={60}
            placeholder="Your name"
            onChange={(event) => {
              setPreparedBy(event.target.value);
            }}
          />
        </div>
        <Button variant="primary" icon="download" onClick={download}>
          Download client report
        </Button>
      </div>
      <p className="field-hint">
        {pluralize(findings.length, 'finding')}. The report is a standalone HTML file made in this
        browser; nothing is uploaded.
      </p>
    </section>
  );
}
