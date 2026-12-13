import { describe, expect, it } from 'vitest';
import { parseTap, tapCompletenessProblem, targetClassFromText } from './tap';

const HASH = 'a'.repeat(64);

describe('TAP parsing', () => {
  it('parses plan, assertions, directives, diagnostics and metadata', () => {
    const parsed = parseTap(
      [
        'TAP version 13',
        '# supabase-cli: 3.1.0',
        '# postgres: 17.11',
        '# pgtap: 1.3.3',
        '# executed-at: 2026-11-17T09:00:00Z',
        '# target: local disposable stack',
        `# artifact-sha256: ${HASH}`,
        '1..3',
        'ok 1 - Scenario scenario-a: customer reads own order',
        'not ok 2 - Scenario scenario-b: customer reads another order',
        '# have: allowed',
        '# want: denied',
        'ok 3 - Scenario scenario-c: skipped check # SKIP not ready',
        'Files=1, Tests=3',
        'Result: FAIL',
      ].join('\n'),
    );

    expect(parsed.format).toBe('tap');
    expect(parsed.plan).toBe(3);
    expect(parsed.assertions).toHaveLength(3);
    expect(parsed.assertions[0]).toMatchObject({
      number: 1,
      result: 'pass',
      scenarioId: null,
      have: null,
    });
    expect(parsed.assertions[1].result).toBe('fail');
    expect(parsed.assertions[1].have).toBe('allowed');
    expect(parsed.assertions[1].want).toBe('denied');
    expect(parsed.assertions[2].result).toBe('skip');
    expect(parsed.assertions[2].directive).toBe('skip');
    expect(parsed.environment.supabaseCliVersion).toBe('3.1.0');
    expect(parsed.environment.postgresVersion).toBe('17.11');
    expect(parsed.environment.pgtapVersion).toBe('1.3.3');
    expect(parsed.environment.declaredArtifactSha256).toBe(HASH);
    expect(parsed.summary.tests).toBe(3);
    expect(parsed.summary.result).toBe('fail');
    expect(parsed.errors).toEqual([]);
  });

  it('ignores metadata headers named after object prototype members', () => {
    const baseline = parseTap('1..1\nok 1 - Scenario scenario-a: reads own row');
    const parsed = parseTap(
      [
        '# constructor: injected',
        '# tostring: injected',
        '1..1',
        'ok 1 - Scenario scenario-a: reads own row',
      ].join('\n'),
    );
    expect(parsed.environment).toEqual(baseline.environment);
    expect(Object.keys(parsed.environment)).toEqual(Object.keys(baseline.environment));
  });

  it('treats TODO as an unknown result rather than a pass', () => {
    const parsed = parseTap('1..1\nok 1 - Scenario scenario-a: later # TODO revisit');
    expect(parsed.assertions[0].result).toBe('unknown');
    expect(parsed.assertions[0].directive).toBe('todo');
  });

  it('records bail out and marks it as a warning', () => {
    const parsed = parseTap('1..1\nBail out! fixture setup failed');
    expect(parsed.bailOut).toBe('fixture setup failed');
    expect(parsed.warnings.some((warning) => warning.includes('Bail out'))).toBe(true);
  });

  it('reports summary-only pg_prove output without inventing assertions or a plan', () => {
    const parsed = parseTap('Files=1, Tests=7\nResult: PASS');
    expect(parsed.assertions).toHaveLength(0);
    expect(parsed.format).toBe('pg-prove');
    expect(parsed.plan).toBeNull();
    expect(parsed.summary.tests).toBe(7);
    expect(parsed.summary.result).toBe('pass');
    expect(parsed.warnings.some((warning) => /incomplete/i.test(warning))).toBe(true);
  });

  it('keeps a pg_prove test count separate from an explicit TAP plan', () => {
    const parsed = parseTap(
      [
        'ok 1 - Scenario scenario-a: x',
        'ok 2 - Scenario scenario-b: y',
        'Files=1, Tests=2',
        'Result: PASS',
        'All tests successful.',
      ].join('\n'),
    );

    expect(parsed.plan).toBeNull();
    expect(parsed.summary.tests).toBe(2);
    expect(parsed.summary.result).toBe('pass');
    expect(parsed.warnings.some((warning) => /explicit TAP plan/i.test(warning))).toBe(true);
  });

  it('rejects text that looks nothing like execution output', () => {
    const parsed = parseTap('Hello, this is a migration file with no test output.');
    expect(parsed.errors.length).toBeGreaterThan(0);
    expect(parsed.assertions).toHaveLength(0);
  });

  it('warns about conflicting plans and declares the evidence incomplete', () => {
    const parsed = parseTap('1..2\nok 1 - Scenario scenario-a: x\n1..3');
    expect(parsed.plan).toBe(3);
    expect(parsed.warnings.some((warning) => /conflicting plans/i.test(warning))).toBe(true);
  });

  it('ignores a malformed hash header instead of trusting it', () => {
    const parsed = parseTap('# artifact-sha256: not-a-hash\n1..1\nok 1 - Scenario scenario-a: x');
    expect(parsed.environment.declaredArtifactSha256).toBeNull();
    expect(parsed.warnings.some((warning) => /malformed/i.test(warning))).toBe(true);
  });

  it('flags hosted targets in the artifact text', () => {
    const parsed = parseTap('# target: db.abcdefghijkl.supabase.co\n1..1\nok 1 - Scenario scenario-a: x');
    expect(parsed.warnings.some((warning) => /hosted/i.test(warning))).toBe(true);
    expect(targetClassFromText(parsed)).toBe('self-declared-hosted');
  });

  it('classifies a declared local target as self-declared local', () => {
    const parsed = parseTap('# target: local disposable stack\n1..1\nok 1 - Scenario scenario-a: x');
    expect(targetClassFromText(parsed)).toBe('self-declared-local');
  });

  it('checks hosted terms first and anchors local terms', () => {
    const classify = (target: string) =>
      targetClassFromText(parseTap(`# target: ${target}\n1..1\nok 1 - Scenario scenario-a: x`));
    expect(classify('remote prod db.localhost')).toBe('self-declared-hosted');
    expect(classify('local but production replica')).toBe('self-declared-hosted');
    expect(classify('postgresql://postgres@127.0.0.1:54322/postgres')).toBe('self-declared-local');
    expect(classify('localhost.attacker.example')).toBe('unstated');
    expect(classify('reproducible staging')).toBe('unstated');
  });

  it('parses directives in linear time on pathological whitespace', () => {
    const padding = ' '.repeat(200_000);
    const lines = [
      `ok 1 - Scenario scenario-a: x${padding}y`,
      `ok 2 - Scenario scenario-b: x${padding}# nope`,
      `ok 3 - Scenario scenario-c: x${padding}#${padding}SKIP later`,
      `bail out!${padding}x\u2028y`,
    ];
    const started = performance.now();
    const parsed = parseTap(['1..3', ...lines].join('\n'));
    expect(performance.now() - started).toBeLessThan(500);
    expect(parsed.assertions.map((assertion) => assertion.directive)).toEqual([null, null, 'skip']);
    expect(parsed.assertions[2].description).toBe('Scenario scenario-c: x (later)');
  });
});

describe('TAP fail-closed integrity', () => {
  const codes = (text: string) => parseTap(text).integrity.map((issue) => issue.code);

  it('never lets a later passing summary override an earlier failure', () => {
    const parsed = parseTap(
      [
        '1..1',
        'ok 1 - Scenario scenario-a: x',
        'Result: FAIL',
        'All tests successful.',
        'Result: PASS',
      ].join('\n'),
    );

    expect(parsed.summary.result).toBe('fail');
    expect(parsed.integrity.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(['result-fail', 'contradictory-summary']),
    );
  });

  it('keeps dubious file results and failed subtests pessimistic', () => {
    const parsed = parseTap(
      [
        '1..1',
        'ok 1 - Scenario scenario-a: x',
        './supabase/tests/tasks.sql .. dubious',
        'Failed 1/1 subtests',
        'Result: PASS',
      ].join('\n'),
    );

    expect(parsed.summary.result).toBe('fail');
    expect(parsed.summary.failedSubtests).toBe('1/1');
    expect(parsed.integrity.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(['dubious-result', 'failed-subtests', 'contradictory-summary']),
    );
  });

  it('reports repeated and conflicting plans as integrity issues', () => {
    const repeated = parseTap('1..2\nok 1 - a: x\nok 2 - b: y\n1..2');
    expect(repeated.integrity.map((issue) => issue.code)).toContain('repeated-plan');

    const conflicting = parseTap('1..2\nok 1 - a: x\nok 2 - b: y\n1..3');
    expect(conflicting.integrity.map((issue) => issue.code)).toContain('conflicting-plan');
  });

  it('flags a pg_prove summary count that contradicts the plan', () => {
    const parsed = parseTap(
      '1..2\nok 1 - Scenario scenario-a: x\nok 2 - Scenario scenario-b: y\nFiles=1, Tests=3',
    );
    expect(parsed.integrity.map((issue) => issue.code)).toContain('summary-plan-mismatch');
  });

  it('validates assertion numbering instead of trusting it', () => {
    expect(codes('1..2\nok 1 - a: x\nok 1 - b: y')).toContain('assertion-number-duplicate');
    expect(codes('1..2\nok - a: x\nok 2 - b: y')).toContain('assertion-number-mixed');
    expect(codes('1..2\nok 2 - a: x\nok 1 - b: y')).toContain('assertion-number-out-of-order');
    expect(codes('1..2\nok 1 - a: x\nok 3 - b: y')).toContain('assertion-number-out-of-range');
    expect(codes('1..3\nok 1 - a: x\nok 3 - b: y')).toContain('assertion-number-missing');
  });

  it('rejects a run whose assertions are all unnumbered', () => {
    const parsed = parseTap('1..2\nok - Scenario scenario-a: x\nok - Scenario scenario-b: y');
    expect(parsed.integrity.map((issue) => issue.code)).toContain('assertion-number-unnumbered');
    expect(parsed.assertions).toHaveLength(2);
    expect(parsed.assertions.map((assertion) => assertion.number)).toEqual([null, null]);
  });

  it('keeps the first of conflicting target and pack hash headers', () => {
    const parsed = parseTap(
      [
        '# target: local disposable stack',
        '# target: db.abcdefghijkl.supabase.co',
        `# test-pack-sha256: ${HASH}`,
        `# test-pack-sha256: ${'b'.repeat(64)}`,
        '1..1',
        'ok 1 - Scenario scenario-a: x',
      ].join('\n'),
    );

    expect(parsed.environment.target).toBe('local disposable stack');
    expect(parsed.environment.declaredPackSha256).toBe(HASH);
    expect(parsed.integrity.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(['conflicting-target', 'conflicting-pack-hash']),
    );
  });

  it('does not let a local target header hide a hosted endpoint hint', () => {
    const parsed = parseTap(
      [
        '# target: local disposable stack',
        '# connection: db.abcdefghijkl.supabase.co',
        '1..1',
        'ok 1 - Scenario scenario-a: x',
      ].join('\n'),
    );

    expect(targetClassFromText(parsed)).toBe('self-declared-hosted');
    expect(parsed.integrity.map((issue) => issue.code)).toContain('hosted-target');
  });

  it('records bail out as a typed integrity issue', () => {
    const parsed = parseTap('1..1\nBail out! fixture setup failed');
    expect(parsed.integrity.map((issue) => issue.code)).toContain('bail-out');
  });
});

describe('TAP plan completeness', () => {
  it('accepts a positive plan whose assertions are numbered 1..plan', () => {
    const parsed = parseTap('1..2\nok 1 - a: x\nok 2 - b: y');
    expect(tapCompletenessProblem(parsed)).toBeNull();
  });

  it('rejects a missing or non-positive plan', () => {
    expect(tapCompletenessProblem(parseTap('ok 1 - a: x'))).toMatch(/missing/i);
    expect(tapCompletenessProblem(parseTap('1..0'))).toMatch(/positive integer/i);
  });

  it('rejects assertion counts that do not equal the plan', () => {
    expect(tapCompletenessProblem(parseTap('1..3\nok 1 - a: x\nok 2 - b: y'))).toMatch(
      /2 assertions but the TAP plan declares 3/i,
    );
    expect(tapCompletenessProblem(parseTap('1..1\nok 1 - a: x\nok 2 - b: y'))).toMatch(
      /2 assertions but the TAP plan declares 1/i,
    );
  });

  it('rejects numbering that is not the complete ordered sequence', () => {
    const parsed = parseTap('1..2\nok 1 - a: x\nok 2 - b: y');
    parsed.assertions[1].number = 3;
    expect(tapCompletenessProblem(parsed)).toMatch(/complete ordered sequence/i);
  });
});
