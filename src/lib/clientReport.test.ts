import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildClientReportDocument, clientReportFileName } from './clientReport';
import { SAMPLE_REPORT, buildSampleReport } from './sampleReport';
import { parseMigrationFiles } from './sqlImport';
import { expectDefined } from '../test/expectDefined';

function sampleFiles() {
  return readdirSync(SAMPLE_REPORT.examplesDir)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => {
      const text = readFileSync(`${SAMPLE_REPORT.examplesDir}/${name}`, 'utf8');
      return { name, size: Buffer.byteLength(text), text };
    });
}

describe('client report', () => {
  it('matches the committed sample report (run npm run report:sample after changes)', () => {
    expect(buildSampleReport(sampleFiles())).toBe(readFileSync(SAMPLE_REPORT.outputPath, 'utf8'));
  });

  it('reports every deliberate mistake in the fictional schema', () => {
    const markup = buildSampleReport(sampleFiles());
    for (const code of ['RLS-001', 'RLS-002', 'RLS-003', 'RLS-004', 'RLS-005', 'RLS-006', 'RLS-007', 'RLS-008']) {
      expect(markup).toContain(code);
    }
    expect(markup).toContain('5</strong><span>High');
    expect(markup).not.toMatch(/\bsecure\b|\bcertified\b/i);
  });

  it('escapes client-supplied names, table names and policy names', () => {
    const sql = `create table public."<img src=x>" (id int primary key);
alter table public."<img src=x>" enable row level security;
create policy "<script>alert(1)</script>" on public."<img src=x>" for update to authenticated using (true);`;
    const { inventory } = parseMigrationFiles([{ name: '<b>.sql', size: sql.length, text: sql }]);
    const markup = buildClientReportDocument({
      inventory: expectDefined(inventory, 'parsed inventory'),
      clientName: '<i>Acme</i>',
      preparedBy: '"Sid"',
      reportDate: '2026-12-13',
    });
    expect(markup).not.toContain('<script>alert');
    expect(markup).not.toContain('<img src=x>');
    expect(markup).not.toContain('<i>Acme</i>');
    expect(markup).toContain('&lt;i&gt;Acme&lt;/i&gt;');
    expect(markup).toContain('&quot;Sid&quot;');
  });

  it('builds a safe file name', () => {
    expect(clientReportFileName('Acme Corp / EU', '2026-12-13')).toBe('rlspect-acme-corp-eu-rls-review-2026-12-13.html');
    expect(clientReportFileName('***', '2026-12-13')).toBe('rlspect-client-rls-review-2026-12-13.html');
  });
});
