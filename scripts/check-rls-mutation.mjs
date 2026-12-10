#!/usr/bin/env node
// Mutation check for the pgTAP pack: run against the harness with RLS *disabled*, every deny
// assertion must fail. A deny assertion that still passes proves nothing about RLS.
// Usage: node scripts/check-rls-mutation.mjs <tap-output-file>
import { readFileSync } from 'node:fs';
import { argv, exit, stderr, stdout } from 'node:process';
import { pathToFileURL } from 'node:url';

const ASSERTION = /^(not )?ok (\d+)(.*)$/;
const PLAN = /^1\.\.(\d+)/;
const DENY = /\bden(y|ied)\b/i;

/**
 * Pure check over raw TAP text (pg_prove --verbose output; non-TAP lines are ignored).
 * @param {string} text
 */
export function checkRlsMutation(text) {
  /** @type {{ number: number; ok: boolean; kind: 'deny' | 'allow'; description: string }[]} */
  const assertions = [];
  let plan = 0;
  let planLines = 0;
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trimEnd();
    const planMatch = PLAN.exec(line);
    if (planMatch) {
      // pg_prove prints one plan per test file; the pack may grow to several files.
      plan += Number(planMatch[1]);
      planLines += 1;
      continue;
    }
    const match = ASSERTION.exec(line);
    if (!match) continue;
    const description = (match[3] ?? '').replace(/^ - /, '');
    assertions.push({
      number: Number(match[2]),
      ok: !match[1],
      kind: DENY.test(description) ? 'deny' : 'allow',
      description,
    });
  }

  const deny = assertions.filter((item) => item.kind === 'deny');
  const allow = assertions.filter((item) => item.kind === 'allow');
  const errors = [];
  if (planLines === 0) errors.push('no TAP plan line (1..N) found; was pg_prove run with --verbose?');
  if (assertions.length !== plan) {
    errors.push(`parsed ${assertions.length} assertions but the plan declares ${plan} (truncated or aborted run?)`);
  }
  if (deny.length === 0) errors.push('no deny assertions found; the mutation check would be vacuous');
  for (const item of deny.filter((entry) => entry.ok)) {
    errors.push(`deny assertion ${item.number} still passes with RLS disabled: ${item.description}`);
  }
  return {
    plan,
    errors,
    summary: {
      deny: { ok: deny.filter((item) => item.ok).length, notOk: deny.filter((item) => !item.ok).length },
      allow: { ok: allow.filter((item) => item.ok).length, notOk: allow.filter((item) => !item.ok).length },
    },
  };
}

if (argv[1] && import.meta.url === pathToFileURL(argv[1]).href) {
  const file = argv[2];
  if (!file) {
    stderr.write('usage: node scripts/check-rls-mutation.mjs <tap-output-file>\n');
    exit(2);
  }
  const { plan, errors, summary } = checkRlsMutation(readFileSync(file, 'utf8'));
  stdout.write(
    [
      `RLS-disabled mutation check (${file}), plan 1..${plan}`,
      'kind   ok  not-ok',
      `deny  ${String(summary.deny.ok).padStart(3)}  ${String(summary.deny.notOk).padStart(6)}   (every deny must be not-ok)`,
      `allow ${String(summary.allow.ok).padStart(3)}  ${String(summary.allow.notOk).padStart(6)}   (informational)`,
      '',
    ].join('\n'),
  );
  for (const error of errors) stderr.write(`FAIL: ${error}\n`);
  if (errors.length > 0) exit(1);
  stdout.write('PASS: every deny assertion failed once RLS was disabled.\n');
}
