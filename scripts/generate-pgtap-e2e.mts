import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildE2eHarness, E2E_CASES } from '../src/lib/e2e/harness';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fixtureNames = [
  '20261117090000_tasks_e2e.sql',
  '20261117200000_events_partitioned_e2e.sql',
];
const fixtures = fixtureNames.map((name) => ({
  name,
  text: readFileSync(join(root, 'supabase', 'migrations', name), 'utf8'),
}));
const { pack } = buildE2eHarness(fixtures);

if (pack.status !== 'generated' || !pack.sqlFile) {
  console.error('Generator produced no SQL for the harness fixture.');
  for (const item of pack.excluded) {
    console.error(`- ${item.scenarioId}: ${item.code} — ${item.reason}`);
  }
  process.exit(1);
}
if (pack.excluded.length > 0) {
  console.error('Expected all harness scenarios to be generatable, but some were excluded:');
  for (const item of pack.excluded) {
    console.error(`- ${item.scenarioId}: ${item.code} — ${item.reason}`);
  }
  process.exit(1);
}
if (pack.assertions !== E2E_CASES.length) {
  console.error(`Expected ${E2E_CASES.length} assertions, generated ${pack.assertions}.`);
  process.exit(1);
}

for (const file of [pack.sqlFile, pack.readme]) {
  const target = join(root, file.name);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, file.contents, 'utf8');
  console.log(`wrote ${file.name}`);
}
console.log(
  `generated ${pack.assertions} assertions from ${pack.provenance.files.join(', ')} (0 excluded)`,
);
