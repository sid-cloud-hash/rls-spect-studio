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
  type IngestInput,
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

const LOCAL_TARGET = 'local disposable Supabase stack';

function passingTap(target: string | null, packHash: string | null): string {
  const lines = ['TAP version 13'];
  if (target) lines.push(`# target: ${target}`);
  if (packHash) lines.push(`# test-pack-sha256: ${packHash}`);
  lines.push(
    '1..2',
    'ok 1 - Scenario scenario-a: customer reads own order',
    'ok 2 - Scenario scenario-b: customer cannot read another order',
  );
  return lines.join('\n');
}

describe('evidence ingestion', () => {
  it('records a complete, bound local run as parsed assertions passed', async () => {
    const packHash = await sha256Hex(PACK_SQL);
    const evidence = await ingestEvidence({
      fileName: 'run.tap',
      text: passingTap(LOCAL_TARGET, packHash),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.status).toBe('passed');
    expect(evidence.id).toMatch(/^EVD-20261117100000000-/);
    expect(evidence.format).toBe('tap');
    expect(evidence.environment.targetClass).toBe('self-declared-local');
    expect(evidence.totals).toMatchObject({ total: 2, passed: 2, failed: 0, missing: 0 });
    expect(evidence.records.map((record) => record.status)).toEqual(['passed', 'passed']);
    expect(evidence.testPackSha256).toBe(packHash);
    expect(evidence.declaredPackSha256).toBe(packHash);
    expect(evidence.packIdentity?.suiteName).toBe('Imported suite');
    expect(evidence.errors).toEqual([]);
  });

  it('never passes passing assertions that declare no execution target', async () => {
    const packHash = await sha256Hex(PACK_SQL);
    const evidence = await ingestEvidence({
      fileName: 'run.tap',
      text: passingTap(null, packHash),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.environment.targetClass).toBe('unstated');
    expect(evidence.status).toBe('incomplete');
    expect(evidence.warnings.some((warning) => /does not declare an execution target/i.test(warning))).toBe(
      true,
    );
  });

  it('never turns a failed assertion into a passing run', async () => {
    const packHash = await sha256Hex(PACK_SQL);
    const evidence = await ingestEvidence({
      fileName: 'run.tap',
      text: [
        `# target: ${LOCAL_TARGET}`,
        `# test-pack-sha256: ${packHash}`,
        '1..2',
        'ok 1 - Scenario scenario-a: customer reads own order',
        'not ok 2 - Scenario scenario-b: customer read another order',
        '# have: true',
        '# want: false',
      ].join('\n'),
      now,
      pack: pack(),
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

  it('does not let a pg_prove summary count stand in for an explicit TAP plan', async () => {
    const packHash = await sha256Hex(PACK_SQL);
    const evidence = await ingestEvidence({
      fileName: 'summary-count.tap',
      text: [
        `# target: ${LOCAL_TARGET}`,
        `# test-pack-sha256: ${packHash}`,
        'ok 1 - Scenario scenario-a: customer reads own order',
        'ok 2 - Scenario scenario-b: customer cannot read another order',
        'Files=1, Tests=2',
        'Result: PASS',
        'All tests successful.',
      ].join('\n'),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.plan).toBeNull();
    expect(evidence.status).toBe('incomplete');
    expect(evidence.warnings.some((warning) => /explicit TAP plan/i.test(warning))).toBe(true);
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

  it('recomputes the artifact hash and does not trust a self-declared hash', async () => {
    const packHash = await sha256Hex(PACK_SQL);
    const text = [`# artifact-sha256: ${'0'.repeat(64)}`, passingTap(LOCAL_TARGET, packHash)].join(
      '\n',
    );
    const evidence = await ingestEvidence({
      fileName: 'run.tap',
      text,
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.artifactSha256).toBe(await sha256Hex(text));
    expect(evidence.status).toBe('passed');
    expect(evidence.warnings.some((warning) => /artifact-sha256/i.test(warning))).toBe(true);
    expect(evidence.errors).toEqual([]);
  });

  it('requires the pack hash to be declared in the artifact', async () => {
    const evidence = await ingestEvidence({
      fileName: 'run.tap',
      text: passingTap(LOCAL_TARGET, null),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.declaredPackSha256).toBeNull();
    expect(evidence.status).toBe('incomplete');
    expect(evidence.warnings.some((warning) => /does not declare a test-pack/i.test(warning))).toBe(
      true,
    );
  });

  it('treats a mismatched test-pack hash as incomplete', async () => {
    const evidence = await ingestEvidence({
      fileName: 'run.tap',
      text: passingTap(LOCAL_TARGET, 'b'.repeat(64)),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.declaredPackSha256).toBe('b'.repeat(64));
    expect(evidence.testPackSha256).toBe(await sha256Hex(PACK_SQL));
    expect(evidence.status).toBe('incomplete');
    expect(evidence.warnings.some((warning) => /different test-pack/i.test(warning))).toBe(true);
  });

  it('does not certify a self-declared hosted target even with a matching pack', async () => {
    const packHash = await sha256Hex(PACK_SQL);
    const evidence = await ingestEvidence({
      fileName: 'run.tap',
      text: passingTap('db.abcdefghijkl.supabase.co', packHash),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.environment.targetClass).toBe('self-declared-hosted');
    expect(evidence.status).toBe('incomplete');
    expect(evidence.warnings.some((warning) => /hosted target/i.test(warning))).toBe(true);
  });

  it('requires a selected project and suite before evidence can pass', async () => {
    const packHash = await sha256Hex(PACK_SQL);
    const text = passingTap(LOCAL_TARGET, packHash);

    const noProject = await ingestEvidence({
      fileName: 'run.tap',
      text,
      now,
      pack: pack(),
      project: null,
      suite: suite(),
      scenarios: SCENARIOS,
    });
    expect(noProject.status).toBe('incomplete');
    expect(noProject.warnings.some((warning) => /cannot be bound/i.test(warning))).toBe(true);

    const noSuite = await ingestEvidence({
      fileName: 'run.tap',
      text,
      now,
      pack: pack(),
      project: project(),
      suite: null,
      scenarios: SCENARIOS,
    });
    expect(noSuite.status).toBe('incomplete');
  });

  it('never reports a passing result without target, binding and matching hash', async () => {
    const packHash = await sha256Hex(PACK_SQL);
    const base = {
      fileName: 'run.tap',
      now,
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    };
    const cases: IngestInput[] = [
      { ...base, pack: pack(), text: passingTap(null, packHash) },
      { ...base, pack: pack(), text: passingTap('db.abcdefghijkl.supabase.co', packHash) },
      { ...base, pack: pack(), text: passingTap(LOCAL_TARGET, null) },
      { ...base, pack: pack(), text: passingTap(LOCAL_TARGET, 'c'.repeat(64)) },
      { ...base, pack: null, text: passingTap(LOCAL_TARGET, packHash) },
      { ...base, pack: pack(), project: null, text: passingTap(LOCAL_TARGET, packHash) },
      { ...base, pack: pack(), suite: null, text: passingTap(LOCAL_TARGET, packHash) },
    ];

    for (const input of cases) {
      const evidence = await ingestEvidence(input);
      expect(evidence.status).not.toBe('passed');
    }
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
    const packHash = await sha256Hex(PACK_SQL);
    const original = await ingestEvidence({
      fileName: 'run.tap',
      text: passingTap(LOCAL_TARGET, packHash),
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
    const packHash = await sha256Hex(PACK_SQL);
    const original = await ingestEvidence({
      fileName: 'run.tap',
      text: passingTap(LOCAL_TARGET, packHash),
      now,
      pack: pack(),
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
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.status).toBe('incomplete');
    expect(evidence.warnings.some((warning) => /cannot be re-verified/i.test(warning))).toBe(true);
  });

  it('does not treat a recorded JSON pack hash as a declaration by the artifact', async () => {
    const original = await ingestEvidence({
      fileName: 'run.tap',
      text: passingTap(LOCAL_TARGET, null),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });
    expect(original.status).toBe('incomplete');

    const reimported = await ingestEvidence({
      fileName: 'recorded-only.json',
      text: buildEvidenceJson(original),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(reimported.status).toBe('incomplete');
    expect(
      reimported.warnings.some((warning) => /does not declare a test-pack/i.test(warning)),
    ).toBe(true);
  });

  it('does not let JSON pack.declaredSha256 substitute for a missing raw TAP header', async () => {
    const packHash = await sha256Hex(PACK_SQL);
    const original = await ingestEvidence({
      fileName: 'run.tap',
      text: passingTap(LOCAL_TARGET, null),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });
    expect(original.status).toBe('incomplete');

    const json = JSON.parse(buildEvidenceJson(original)) as {
      rawTap: string;
      pack: { declaredSha256: string | null };
    };
    expect(json.rawTap).not.toContain('test-pack-sha256');
    json.pack.declaredSha256 = packHash;

    const reimported = await ingestEvidence({
      fileName: 'json-only-hash.json',
      text: JSON.stringify(json),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(reimported.declaredPackSha256).toBeNull();
    expect(reimported.status).toBe('incomplete');
    expect(
      reimported.warnings.some((warning) => /does not declare a test-pack/i.test(warning)),
    ).toBe(true);
  });

  it('keeps contradictory raw TAP and JSON declared pack hashes incomplete', async () => {
    const packHash = await sha256Hex(PACK_SQL);
    const original = await ingestEvidence({
      fileName: 'run.tap',
      text: passingTap(LOCAL_TARGET, packHash),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });
    expect(original.status).toBe('passed');

    const json = JSON.parse(buildEvidenceJson(original)) as {
      pack: { declaredSha256: string };
    };
    json.pack.declaredSha256 = 'f'.repeat(64);

    const reimported = await ingestEvidence({
      fileName: 'contradictory-pack.json',
      text: JSON.stringify(json),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(reimported.declaredPackSha256).toBe(packHash);
    expect(reimported.status).toBe('incomplete');
    expect(
      reimported.warnings.some((warning) => /declaredSha256.*contradict|contradict.*declaredSha256/i.test(warning)),
    ).toBe(true);
  });

  it('treats a recorded JSON pack hash that conflicts with the selected pack as incomplete', async () => {
    const packHash = await sha256Hex(PACK_SQL);
    const original = await ingestEvidence({
      fileName: 'run.tap',
      text: passingTap(LOCAL_TARGET, packHash),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });
    expect(original.status).toBe('passed');

    const json = JSON.parse(buildEvidenceJson(original)) as { pack: { sha256: string } };
    json.pack.sha256 = 'd'.repeat(64);

    const reimported = await ingestEvidence({
      fileName: 'other-pack.json',
      text: JSON.stringify(json),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(reimported.status).toBe('incomplete');
    expect(
      reimported.warnings.some((warning) => /exported for a different generated pack/i.test(warning)),
    ).toBe(true);
  });

  it('treats a JSON record whose TAP-declared pack hash conflicts with the selected pack as incomplete', async () => {
    const packHash = await sha256Hex(PACK_SQL);
    const original = await ingestEvidence({
      fileName: 'run.tap',
      text: passingTap(LOCAL_TARGET, packHash),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });
    expect(original.status).toBe('passed');

    const otherHash = 'e'.repeat(64);
    const json = JSON.parse(buildEvidenceJson(original)) as {
      rawTap: string;
      source: { sha256: string };
      pack: { declaredSha256: string };
    };
    json.rawTap = json.rawTap.replace(packHash, otherHash);
    json.source.sha256 = await sha256Hex(json.rawTap);
    json.pack.declaredSha256 = otherHash;

    const reimported = await ingestEvidence({
      fileName: 'foreign-declaration.json',
      text: JSON.stringify(json),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(reimported.status).toBe('incomplete');
    expect(
      reimported.warnings.some((warning) => /different test-pack SHA-256/i.test(warning)),
    ).toBe(true);
  });

  it('refuses a generated pack whose provenance names another project or suite', async () => {
    const packHash = await sha256Hex(PACK_SQL);
    const foreignSuite: TestPackResult = {
      ...pack(),
      provenance: { ...pack().provenance, suiteId: 'suite-other' },
    };
    const fromOtherSuite = await ingestEvidence({
      fileName: 'run.tap',
      text: passingTap(LOCAL_TARGET, packHash),
      now,
      pack: foreignSuite,
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });
    expect(fromOtherSuite.status).toBe('incomplete');
    expect(
      fromOtherSuite.warnings.some((warning) => /different project or suite/i.test(warning)),
    ).toBe(true);

    const foreignProject: TestPackResult = {
      ...pack(),
      provenance: { ...pack().provenance, projectId: 'proj-other' },
    };
    const fromOtherProject = await ingestEvidence({
      fileName: 'run.tap',
      text: passingTap(LOCAL_TARGET, packHash),
      now,
      pack: foreignProject,
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });
    expect(fromOtherProject.status).toBe('incomplete');
  });

  it('refuses JSON whose recorded pack identity names another project or suite', async () => {
    const packHash = await sha256Hex(PACK_SQL);
    const original = await ingestEvidence({
      fileName: 'run.tap',
      text: passingTap(LOCAL_TARGET, packHash),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });
    expect(original.status).toBe('passed');

    const json = JSON.parse(buildEvidenceJson(original)) as {
      pack: { identity: { suiteId: string } };
    };
    json.pack.identity.suiteId = 'suite-other';

    const reimported = await ingestEvidence({
      fileName: 'other-identity.json',
      text: JSON.stringify(json),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(reimported.status).toBe('incomplete');
    expect(
      reimported.warnings.some((warning) => /different project or suite/i.test(warning)),
    ).toBe(true);
  });

  it('ignores recorded JSON status, totals and assertions in favour of the raw TAP', async () => {
    const packHash = await sha256Hex(PACK_SQL);
    const failingTap = passingTap(LOCAL_TARGET, packHash).replace(
      'ok 2 - Scenario scenario-b',
      'not ok 2 - Scenario scenario-b',
    );
    const original = await ingestEvidence({
      fileName: 'run.tap',
      text: failingTap,
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });
    expect(original.status).toBe('failed');

    const json = JSON.parse(buildEvidenceJson(original)) as {
      execution: {
        status: string;
        totals: Record<string, number>;
        assertions: unknown[];
        records: unknown[];
      };
    };
    json.execution.status = 'passed';
    json.execution.totals = { total: 2, passed: 2, failed: 0, skipped: 0, unknown: 0, missing: 0 };
    json.execution.assertions = [];
    json.execution.records = [];

    const reimported = await ingestEvidence({
      fileName: 'forged-status.json',
      text: JSON.stringify(json),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(reimported.status).toBe('failed');
    expect(reimported.totals.failed).toBe(1);
    expect(reimported.assertions).toHaveLength(2);
  });

  it('still imports older JSON exports that lack pack and environment blocks', async () => {
    const rawTap = passingTap(LOCAL_TARGET, null);
    const rawHash = await sha256Hex(rawTap);
    const legacy = {
      format: 'rls-spect-evidence/v1',
      source: { fileName: 'old-run.tap', sha256: rawHash },
      rawTap,
    };

    const evidence = await ingestEvidence({
      fileName: 'legacy.json',
      text: JSON.stringify(legacy),
      now,
      pack: null,
      project: null,
      suite: null,
      scenarios: SCENARIOS,
    });

    expect(evidence.format).toBe('json');
    expect(evidence.artifactSha256).toBe(rawHash);
    expect(evidence.errors).toEqual([]);
    expect(evidence.environment.targetClass).toBe('self-declared-local');
    expect(evidence.status).toBe('incomplete');
  });

  it('never passes legacy JSON without recorded pack identity even when the selected pack matches', async () => {
    const packHash = await sha256Hex(PACK_SQL);
    const rawTap = passingTap(LOCAL_TARGET, packHash);
    const rawHash = await sha256Hex(rawTap);
    const legacy = {
      format: 'rls-spect-evidence/v1',
      source: { fileName: 'old-run.tap', sha256: rawHash },
      rawTap,
    };

    const evidence = await ingestEvidence({
      fileName: 'legacy.json',
      text: JSON.stringify(legacy),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.format).toBe('json');
    expect(evidence.status).toBe('incomplete');
    expect(
      evidence.warnings.some((warning) => /pack identity|can never pass/i.test(warning)),
    ).toBe(true);
  });

  it('derives the target only from the embedded raw TAP, never from JSON environment', async () => {
    const packHash = await sha256Hex(PACK_SQL);
    const hostedRawTap = passingTap('db.abcdefghijkl.supabase.co', packHash);

    const json = {
      format: 'rls-spect-evidence/v1',
      source: { fileName: 'run.tap', sha256: await sha256Hex(hostedRawTap) },
      pack: {
        sha256: packHash,
        declaredSha256: packHash,
        identity: { projectId: 'proj-imported', suiteId: 'suite-imported' },
      },
      environment: { targetClass: 'self-declared-local' },
      rawTap: hostedRawTap,
    };

    const evidence = await ingestEvidence({
      fileName: 'target-conflict.json',
      text: JSON.stringify(json),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });

    expect(evidence.environment.targetClass).toBe('self-declared-hosted');
    expect(evidence.status).toBe('incomplete');
    expect(evidence.warnings.some((warning) => /contradict/i.test(warning))).toBe(true);
  });

  it('never passes JSON that omits a recorded project, suite or pack hash', async () => {
    const packHash = await sha256Hex(PACK_SQL);
    const rawTap = passingTap(LOCAL_TARGET, packHash);
    const base = {
      format: 'rls-spect-evidence/v1',
      source: { fileName: 'run.tap', sha256: await sha256Hex(rawTap) },
      environment: { targetClass: 'self-declared-local' },
      rawTap,
    };

    const cases = [
      { ...base, pack: { sha256: null, declaredSha256: packHash, identity: { projectId: 'proj-imported', suiteId: 'suite-imported' } } },
      { ...base, pack: { sha256: packHash, declaredSha256: packHash, identity: { projectId: 'proj-imported' } } },
      { ...base, pack: { sha256: packHash, declaredSha256: packHash, identity: { suiteId: 'suite-imported' } } },
    ];

    for (const value of cases) {
      const evidence = await ingestEvidence({
        fileName: 'partial-identity.json',
        text: JSON.stringify(value),
        now,
        pack: pack(),
        project: project(),
        suite: suite(),
        scenarios: SCENARIOS,
      });
      expect(evidence.status).toBe('incomplete');
    }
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

describe('fail-closed classification', () => {
  async function ingestBody(body: string[]) {
    const packHash = await sha256Hex(PACK_SQL);
    return ingestEvidence({
      fileName: 'run.tap',
      text: [
        `# target: ${LOCAL_TARGET}`,
        `# test-pack-sha256: ${packHash}`,
        ...body,
      ].join('\n'),
      now,
      pack: pack(),
      project: project(),
      suite: suite(),
      scenarios: SCENARIOS,
    });
  }

  it('never passes a complete-looking run whose assertions are all unnumbered', async () => {
    const evidence = await ingestBody([
      '1..2',
      'ok - Scenario scenario-a: customer reads own order',
      'ok - Scenario scenario-b: customer cannot read another order',
    ]);

    expect(evidence.status).not.toBe('passed');
    expect(evidence.status).toBe('incomplete');
    expect(evidence.totals).toMatchObject({ total: 2, passed: 2 });
    expect(evidence.records.map((record) => record.status)).toEqual(['passed', 'passed']);
    expect(evidence.warnings.some((warning) => /unnumbered/i.test(warning))).toBe(true);
  });

  it('never passes a failing summary even when every assertion says ok', async () => {
    const evidence = await ingestBody([
      '1..2',
      'ok 1 - Scenario scenario-a: x',
      'ok 2 - Scenario scenario-b: y',
      'Files=1, Tests=2',
      'Result: FAIL',
    ]);

    expect(evidence.status).not.toBe('passed');
    expect(evidence.status).toBe('incomplete');
    expect(evidence.warnings.some((warning) => /Result: FAIL/i.test(warning))).toBe(true);
  });

  it('never passes contradictory plans, numbering or target metadata', async () => {
    const conflictingPlans = await ingestBody([
      '1..2',
      'ok 1 - Scenario scenario-a: x',
      'ok 2 - Scenario scenario-b: y',
      '1..3',
    ]);
    expect(conflictingPlans.status).toBe('incomplete');

    const outOfOrder = await ingestBody([
      '1..2',
      'ok 2 - Scenario scenario-a: x',
      'ok 1 - Scenario scenario-b: y',
    ]);
    expect(outOfOrder.status).toBe('incomplete');

    const hostedHint = await ingestEvidence({
      fileName: 'run.tap',
      text: [
        `# target: ${LOCAL_TARGET}`,
        `# test-pack-sha256: ${await sha256Hex(PACK_SQL)}`,
        '# connection: db.abcdefghijkl.supabase.co',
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
    expect(hostedHint.environment.targetClass).toBe('self-declared-hosted');
    expect(hostedHint.status).toBe('incomplete');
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
