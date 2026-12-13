import { describe, expect, it } from 'vitest';
import type { Project, Scenario, Suite } from './types';
import type { TestPackResult } from './pgtap';
import { generateInsights } from './insights';
import { buildEvidenceJson, ingestEvidence, sha256Hex } from './evidence/engine';
import {
  buildVerifiedReportDocument,
  evidenceJsonFileName,
  verifiedReportFileName,
} from './verifiedReport';

const createdAt = '2026-11-17T08:00:00.000Z';
const now = new Date('2026-11-17T10:00:00.000Z');
const generatedAt = new Date('2026-11-17T12:00:00.000Z');

function project(): Project {
  return {
    id: 'proj-imported',
    name: 'Imported commerce',
    schema: 'public',
    description: '',
    template: 'imported',
    tables: [],
    createdAt,
  };
}

function suite(): Suite {
  return {
    id: 'suite-imported',
    projectId: 'proj-imported',
    name: 'Imported suite',
    description: '',
    createdAt,
  };
}

function scenario(id: string, overrides: Partial<Scenario> = {}): Scenario {
  return {
    id,
    projectId: 'proj-imported',
    suiteId: 'suite-imported',
    table: 'orders',
    operation: 'SELECT',
    identityId: 'user-a',
    expected: 'deny',
    actual: 'not-run',
    evidence: 'none',
    rationale: 'Authored check.',
    evidenceNotes: '',
    origin: 'created',
    createdAt,
    flagged: false,
    observation: {
      source: 'demo-simulation',
      simulated: true,
      description: 'Deterministic demo simulation.',
    },
    ...overrides,
  };
}

const SCENARIOS = [scenario('scenario-a'), scenario('scenario-b')];
const PACK_SQL = '-- generated pgTAP pack for report tests';

function pack(): TestPackResult {
  return {
    status: 'generated',
    sqlFile: { name: 'supabase/tests/imported_test.sql', contents: PACK_SQL },
    readme: { name: 'supabase/tests/README.md', contents: 'readme' },
    generated: [],
    excluded: [],
    assertions: 2,
    provenance: {
      projectId: 'proj-imported',
      projectName: 'Imported commerce',
      suiteId: 'suite-imported',
      suiteName: 'Imported suite',
      inventoryImportedAt: null,
      files: [],
      scenarioIds: ['scenario-a', 'scenario-b'],
    },
  };
}

async function failingEvidence() {
  const packHash = await sha256Hex(PACK_SQL);
  return ingestEvidence({
    fileName: 'run.tap',
    text: [
      'TAP version 13',
      '# supabase-cli: 3.1.0',
      '# postgres: 17.11',
      '# pgtap: 1.3.3',
      '# target: local disposable Supabase stack',
      `# test-pack-sha256: ${packHash}`,
      '1..2',
      'ok 1 - Scenario scenario-a: own row <script>alert(1)</script>',
      'not ok 2 - Scenario scenario-b: foreign row',
      '# have: allowed',
      '# want: denied',
    ].join('\n'),
    now,
    pack: pack(),
    project: project(),
    suite: suite(),
    scenarios: SCENARIOS,
  });
}

describe('verified execution report', () => {
  it('renders a standalone report from imported evidence only', async () => {
    const evidence = await failingEvidence();
    const insights = await generateInsights(evidence);
    const markup = buildVerifiedReportDocument({
      evidence,
      insights,
      preparedBy: 'Analyst',
      generatedAt,
    });

    expect(markup.startsWith('<!doctype html>')).toBe(true);
    expect(markup).toContain(
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">`,
    );
    expect(markup).toContain('<meta name="referrer" content="no-referrer">');
    expect(markup).toContain(evidence.id);
    expect(markup).toContain('Verified execution report');
    expect(markup).toContain('Imported suite');
    expect(markup).toContain('Failures');
    expect(markup).toContain('scenario-b');
    expect(markup).toContain(evidence.artifactSha256);
    expect(markup).toContain('Hashes prove file integrity only');
    expect(markup).toContain('not a security certification');
    expect(markup).toContain('not independently authenticated');
    expect(markup).toContain('Self-declared local target');
    expect(markup).toContain('Recomputed pack SHA-256');
    expect(markup).toContain('Suggestion only');
    expect(markup).toContain('Analyst');
    expect(markup).not.toContain('DEMO · SIMULATED DATA');
    expect(markup).not.toContain('Simulated report');
  });

  it('escapes untrusted assertion text and never injects markup', async () => {
    const evidence = await failingEvidence();
    const markup = buildVerifiedReportDocument({
      evidence,
      insights: [],
      preparedBy: '<img src=x onerror=alert(2)>',
      generatedAt,
    });

    expect(markup).not.toContain('<script>alert(1)</script>');
    expect(markup).not.toContain('<img src=x');
    expect(markup).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(markup).toContain('&lt;img src=x onerror=alert(2)&gt;');
  });

  it('refuses to build a verified report from invalid evidence', async () => {
    const original = await failingEvidence();
    const tampered = JSON.parse(buildEvidenceJson(original)) as { rawTap: string };
    tampered.rawTap = `${tampered.rawTap}\nnot ok 3 - Scenario scenario-a: injected`;

    const invalid = await ingestEvidence({
      fileName: 'tampered.json',
      text: JSON.stringify(tampered),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(invalid.status).toBe('invalid');
    expect(() =>
      buildVerifiedReportDocument({ evidence: invalid, insights: [], preparedBy: 'Analyst', generatedAt }),
    ).toThrow(/invalid evidence/i);
  });

  it('uses stable file names that include the execution id', async () => {
    const evidence = await failingEvidence();
    expect(verifiedReportFileName(evidence)).toContain(evidence.id);
    expect(verifiedReportFileName(evidence)).toMatch(/\.html$/);
    expect(evidenceJsonFileName(evidence)).toMatch(/\.json$/);
  });
});

describe('evidence integrity', () => {
  it('hashes the UTF-8 bytes deterministically', async () => {
    const first = await sha256Hex('rlspect');
    const second = await sha256Hex('rlspect');
    expect(first).toBe(second);
    expect(first).toHaveLength(64);
    expect(first).toMatch(/^[a-f0-9]{64}$/);
  });
});
