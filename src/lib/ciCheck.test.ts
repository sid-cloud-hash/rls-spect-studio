import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { errorCommand, parseFailOn, runCiCheck } from './ciCheck';
import { SAMPLE_REPORT } from './sampleReport';

function sampleFiles() {
  return readdirSync(SAMPLE_REPORT.examplesDir)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => {
      const text = readFileSync(`${SAMPLE_REPORT.examplesDir}/${name}`, 'utf8');
      return { name, size: Buffer.byteLength(text), text };
    });
}

const directory = SAMPLE_REPORT.examplesDir;

describe('GitHub check', () => {
  it('reports the Notely sample with annotations on the right files and lines', () => {
    const result = runCiCheck(sampleFiles(), { failOn: 'high', directory });
    expect(result.counts).toEqual({ high: 5, medium: 1, low: 3 });
    expect(result.failed).toBe(true);
    expect(result.annotations).toHaveLength(9);
    for (const line of result.annotations) {
      expect(line).toMatch(/^::(error|warning|notice) file=examples\/vulnerable-demo\/migrations\/\d+_notely_\w+\.sql,line=\d+,title=RLS-00\d /);
    }
    expect(result.summary).toContain('| 5 | 1 | 3 |');
    expect(result.summary).toContain('Failed: 9 findings in 2 migration files');
  });

  it('fails only at or above the chosen severity', () => {
    expect(runCiCheck(sampleFiles(), { failOn: 'none', directory }).failed).toBe(false);
    expect(runCiCheck(sampleFiles(), { failOn: 'low', directory }).failed).toBe(true);
    const lowOnly = `create table public.notes (id uuid primary key);
alter table public.notes enable row level security;`;
    const files = [{ name: 'only.sql', size: lowOnly.length, text: lowOnly }];
    const result = runCiCheck(files, { failOn: 'high', directory: '.' });
    expect(result.findings.every((finding) => finding.severity !== 'high')).toBe(true);
    expect(result.failed).toBe(false);
  });

  it('keeps repo-controlled names inert in annotations and the summary', () => {
    const sql = `create table public."a|b<img src=x>%0A::stop" (id uuid primary key);`;
    const result = runCiCheck([{ name: 'evil,name:1.sql', size: sql.length, text: sql }], { failOn: 'high', directory: '.' });
    for (const line of result.annotations) {
      expect(line).not.toMatch(/[\r\n]/);
      expect(line).toContain('file=evil%2Cname%3A1.sql');
      expect(line).toContain('%250A');
    }
    expect(result.summary).not.toContain('<img');
    expect(result.summary).toContain('a&#124;b&lt;img');
  });

  it('fails with readable errors when files cannot be imported', () => {
    const result = runCiCheck([{ name: 'notes.txt', size: 1, text: 'x' }], { failOn: 'none', directory: '.' });
    expect(result.failed).toBe(true);
    expect(result.annotations[0]).toMatch(/^::error title=RLSpect::/);
    expect(result.summary).toContain('could not be read');
  });

  it('parses the fail-on input', () => {
    expect(parseFailOn(' High ')).toBe('high');
    expect(parseFailOn('none')).toBe('none');
    expect(parseFailOn('critical')).toBeNull();
    expect(errorCommand('50% done\nnext')).toBe('::error title=RLSpect::50%25 done%0Anext');
  });
});
