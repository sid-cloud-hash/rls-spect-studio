import { describe, expect, it } from 'vitest';
import { parseTap, targetClassFromText } from './tap';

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

  it('reports summary-only pg_prove output without inventing assertions', () => {
    const parsed = parseTap('Files=1, Tests=7\nResult: PASS');
    expect(parsed.assertions).toHaveLength(0);
    expect(parsed.format).toBe('pg-prove');
    expect(parsed.plan).toBe(7);
    expect(parsed.summary.result).toBe('pass');
    expect(parsed.warnings.some((warning) => /incomplete/i.test(warning))).toBe(true);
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
