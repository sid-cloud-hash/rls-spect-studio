import { describe, expect, it } from 'vitest';
import type { Project, Scenario, Suite } from '../types';
import type { TestPackResult } from '../pgtap';
import {
  EVIDENCE_LIMITS,
  EvidenceRejectedError,
  buildEvidenceJson,
  ingestEvidence,
  matchAssertions,
  sha256Hex,
} from './engine';
import { parseTap } from './tap';

const createdAt = '2026-11-17T08:00:00.000Z';
const now = new Date('2026-11-17T10:00:00.000Z');
const PACK_SQL = '-- generated pgTAP pack for tests';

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

const SCENARIOS = [scenario('scenario-a'), scenario('scenario-b')];

const PASSING_TAP = [
  'TAP version 13',
  '1..2',
  'ok 1 - Scenario scenario-a: customer reads own order',
  'ok 2 - Scenario scenario-b: customer cannot read another order',
].join('\n');

describe('evidence ingestion', () => {
  it('records a complete matching run as passed', async () => {
    const evidence = await ingestEvidence({
      fileName: 'run.tap',
      text: PASSING_TAP,
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.status).toBe('passed');
    expect(evidence.id).toMatch(/^EVD-20261117100000000-/);
    expect(evidence.format).toBe('tap');
    expect(evidence.totals).toMatchObject({ total: 2, passed: 2, failed: 0, missing: 0 });
    expect(evidence.records.map((record) => record.status)).toEqual(['passed', 'passed']);
    expect(evidence.testPackSha256).toBe(await sha256Hex(PACK_SQL));
    expect(evidence.packIdentity?.suiteName).toBe('Imported suite');
    expect(evidence.errors).toEqual([]);
  });

  it('never turns a failed assertion into a passing run', async () => {
    const evidence = await ingestEvidence({
      fileName: 'run.tap',
      text: [
        '1..2',
        'ok 1 - Scenario scenario-a: customer reads own order',
        'not ok 2 - Scenario scenario-b: customer read another order',
        '# have: true',
        '# want: false',
      ].join('\n'),
      now,
      pack: null,
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.status).toBe('failed');
    expect(evidence.totals.failed).toBe(1);
    expect(evidence.assertions[1]).toMatchObject({ have: 'true', want: 'false' });
    expect(evidence.records[1].status).toBe('failed');
  });

  it('treats authored scenarios without assertions as missing, never pass', async () => {
    const evidence = await ingestEvidence({
      fileName: 'run.tap',
      text: '1..1\nok 1 - Scenario scenario-a: one of two checks',
      now,
      pack: null,
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.status).toBe('incomplete');
    expect(evidence.totals.missing).toBe(1);
    expect(evidence.records.find((record) => record.scenarioId === 'scenario-b')?.status).toBe(
      'missing',
    );
  });

  it('marks duplicate scenario identifiers ambiguous and incomplete', async () => {
    const evidence = await ingestEvidence({
      fileName: 'run.tap',
      text: [
        '1..2',
        'ok 1 - Scenario scenario-a: first copy',
        'ok 2 - Scenario scenario-a: second copy',
      ].join('\n'),
      now,
      pack: null,
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.status).toBe('incomplete');
    expect(evidence.records[0].status).toBe('unknown');
    expect(evidence.records[0].match).toBe('ambiguous');
    expect(evidence.warnings.some((warning) => /manual review/i.test(warning))).toBe(true);
  });

  it('flags unknown scenario identifiers instead of guessing', async () => {
    const evidence = await ingestEvidence({
      fileName: 'run.tap',
      text: '1..1\nok 1 - Scenario scenario-from-another-pack: not mine',
      now,
      pack: null,
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.status).toBe('incomplete');
    expect(evidence.assertions[0].match).toBe('unknown-id');
    expect(evidence.warnings.some((warning) => /unknown scenario id/i.test(warning))).toBe(true);
  });

  it('treats an assertion without a scenario tag as unlisted', async () => {
    const evidence = await ingestEvidence({
      fileName: 'run.tap',
      text: '1..1\nok 1 - some untagged assertion',
      now,
      pack: null,
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.status).toBe('incomplete');
    expect(evidence.assertions[0].match).toBe('unlisted');
    expect(evidence.totals.missing).toBe(2);
  });

  it('treats an incomplete plan as incomplete', async () => {
    const evidence = await ingestEvidence({
      fileName: 'run.tap',
      text: '1..3\nok 1 - Scenario scenario-a: x\nok 2 - Scenario scenario-b: y',
      now,
      pack: null,
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.status).toBe('incomplete');
    expect(evidence.totals.missing).toBe(0);
  });

  it('requires a plan rather than assuming success', async () => {
    const evidence = await ingestEvidence({
      fileName: 'run.tap',
      text: 'ok 1 - Scenario scenario-a: x\nok 2 - Scenario scenario-b: y',
      now,
      pack: null,
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.plan).toBeNull();
    expect(evidence.status).toBe('incomplete');
  });

  it('treats skipped assertions as incomplete', async () => {
    const evidence = await ingestEvidence({
      fileName: 'run.tap',
      text: [
        '1..2',
        'ok 1 - Scenario scenario-a: x',
        'ok 2 - Scenario scenario-b: y # SKIP not migrated yet',
      ].join('\n'),
      now,
      pack: null,
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.totals.skipped).toBe(1);
    expect(evidence.status).toBe('incomplete');
  });

  it('treats duplicate assertion numbers as untrustworthy', async () => {
    const evidence = await ingestEvidence({
      fileName: 'run.tap',
      text: [
        '1..2',
        'ok 1 - Scenario scenario-a: x',
        'ok 1 - Scenario scenario-b: y',
      ].join('\n'),
      now,
      pack: null,
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.status).toBe('incomplete');
    expect(evidence.warnings.some((warning) => /duplicate assertion number/i.test(warning))).toBe(
      true,
    );
  });

  it('treats summary-only pg_prove output as incomplete', async () => {
    const evidence = await ingestEvidence({
      fileName: 'supabase-test-db.log',
      text: 'Files=1, Tests=7\nResult: PASS',
      now,
      pack: null,
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.format).toBe('pg-prove');
    expect(evidence.assertions).toHaveLength(0);
    expect(evidence.status).toBe('incomplete');
  });

  it('rejects a file whose declared artifact hash does not match', async () => {
    const evidence = await ingestEvidence({
      fileName: 'run.tap',
      text: [
        `# artifact-sha256: ${'0'.repeat(64)}`,
        '1..1',
        'ok 1 - Scenario scenario-a: x',
      ].join('\n'),
      now,
      pack: null,
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.status).toBe('invalid');
    expect(evidence.errors.some((error) => /may have been modified/i.test(error))).toBe(true);
  });

  it('treats a declared pack mismatch as incomplete', async () => {
    const evidence = await ingestEvidence({
      fileName: 'run.tap',
      text: [
        `# test-pack-sha256: ${'b'.repeat(64)}`,
        '1..2',
        'ok 1 - Scenario scenario-a: x',
        'ok 2 - Scenario scenario-b: y',
      ].join('\n'),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.declaredPackSha256).toBe('b'.repeat(64));
    expect(evidence.status).toBe('incomplete');
  });

  it('does not certify a self-declared hosted target', async () => {
    const evidence = await ingestEvidence({
      fileName: 'run.tap',
      text: [
        '# target: db.abcdefghijkl.supabase.co',
        '1..2',
        'ok 1 - Scenario scenario-a: x',
        'ok 2 - Scenario scenario-b: y',
      ].join('\n'),
      now,
      pack: null,
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.environment.targetClass).toBe('self-declared-hosted');
    expect(evidence.status).toBe('incomplete');
  });

  it('rejects unsupported, empty, binary and oversized artifacts', async () => {
    const base = {
      now,
      pack: null,
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    };

    await expect(ingestEvidence({ ...base, fileName: 'notes.docx', text: 'ok 1 - x' })).rejects.toBeInstanceOf(
      EvidenceRejectedError,
    );
    await expect(ingestEvidence({ ...base, fileName: 'empty.tap', text: '' })).rejects.toThrow(
      /empty/i,
    );
    await expect(
      ingestEvidence({ ...base, fileName: 'binary.tap', text: 'ok 1 - Scenario scenario-a: x\u0000' }),
    ).rejects.toThrow(/binary/i);
    await expect(
      ingestEvidence({
        ...base,
        fileName: 'huge.tap',
        text: 'x'.repeat(EVIDENCE_LIMITS.maxBytes + 1),
      }),
    ).rejects.toThrow(/limited/i);
  });

  it('rejects too many assertions', async () => {
    const lines = ['1..2001'];
    for (let index = 1; index <= 2001; index += 1) {
      lines.push(`ok ${index} - Scenario scenario-a: repeat ${index}`);
    }

    const evidence = await ingestEvidence({
      fileName: 'many.tap',
      text: lines.join('\n'),
      now,
      pack: null,
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.status).toBe('invalid');
    expect(evidence.errors.some((error) => /more than 2000 assertions/i.test(error))).toBe(true);
  });

  it('round-trips evidence JSON and catches a tampered embedded artifact', async () => {
    const original = await ingestEvidence({
      fileName: 'run.tap',
      text: PASSING_TAP,
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    const json = buildEvidenceJson(original);
    const reimported = await ingestEvidence({
      fileName: 'evidence.json',
      text: json,
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(reimported.format).toBe('json');
    expect(reimported.status).toBe('passed');
    expect(reimported.artifactSha256).toBe(original.artifactSha256);
    expect(reimported.executedAt).toBe(original.executedAt);

    const tampered = JSON.parse(json) as { rawTap: string };
    tampered.rawTap = `${tampered.rawTap}\nnot ok 3 - Scenario scenario-a: injected`;
    const tamperedEvidence = await ingestEvidence({
      fileName: 'tampered.json',
      text: JSON.stringify(tampered),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(tamperedEvidence.status).toBe('invalid');
    expect(tamperedEvidence.errors.some((error) => /does not match/i.test(error))).toBe(true);
  });

  it('treats JSON without embedded raw TAP as incomplete', async () => {
    const original = await ingestEvidence({
      fileName: 'run.tap',
      text: PASSING_TAP,
      now,
      pack: null,
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });
    const json = JSON.parse(buildEvidenceJson(original)) as Record<string, unknown>;
    delete json.rawTap;

    const evidence = await ingestEvidence({
      fileName: 'no-raw.json',
      text: JSON.stringify(json),
      now,
      pack: null,
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.status).toBe('incomplete');
    expect(evidence.warnings.some((warning) => /cannot be re-verified/i.test(warning))).toBe(true);
  });

  it('rejects JSON that is not an RLSpect evidence export', async () => {
    await expect(
      ingestEvidence({
        fileName: 'other.json',
        text: '{"format":"something-else","results":[]}',
        now,
        pack: null,
        project: project(),
        suite: suite(),
        scenarios: SCENARIOS,
      }),
    ).rejects.toThrow(/rls-spect-evidence\/v1/i);
  });
});

describe('assertion matching', () => {
  it('matches strictly by scenario id and keeps unlisted assertions visible', () => {
    const parsed = parseTap(
      [
        '1..3',
        'ok 1 - Scenario scenario-a: tagged',
        'ok 2 - Scenario scenario-missing: unknown',
        'ok 3 - no tag here',
      ].join('\n'),
    );
    const outcome = matchAssertions(parsed.assertions, SCENARIOS);

    expect(outcome.assertions.map((assertion) => assertion.match)).toEqual([
      'matched',
      'unknown-id',
      'unlisted',
    ]);
    expect(outcome.unknownIds).toEqual(['scenario-missing']);
    expect(outcome.unlisted).toBe(1);
    expect(outcome.missing).toBe(1);
  });
});
