// Entry point of the RLSpect GitHub Action (action.yml). Bundled into action/dist/index.mjs by
// `npm run build:action`; CI fails if the committed bundle is out of date.
// Also runs locally: node action/dist/index.mjs [migrations-folder]
import { appendFileSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { errorCommand, parseFailOn, runCiCheck } from '../src/lib/ciCheck';

/** An action input; GitHub passes an unset input as an empty string. */
function input(name: string, fallback: string): string {
  const value = process.env[`INPUT_${name}`]?.trim();
  return value === undefined || value === '' ? fallback : value;
}

const directory = process.argv[2] ?? input('MIGRATIONS', 'supabase/migrations');
const failOnInput = input('FAIL-ON', 'high');
const failOn = parseFailOn(failOnInput);

function finish(summary: string, outputs: Record<string, string>, failed: boolean): void {
  const summaryFile = process.env['GITHUB_STEP_SUMMARY'];
  if (summaryFile) appendFileSync(summaryFile, summary);
  else console.log(summary);
  const outputFile = process.env['GITHUB_OUTPUT'];
  if (outputFile) {
    appendFileSync(outputFile, Object.entries(outputs).map(([key, value]) => `${key}=${value}\n`).join(''));
  }
  process.exitCode = failed ? 1 : 0;
}

if (failOn === null) {
  console.log(errorCommand(`fail-on must be high, medium, low or none (got "${failOnInput}").`));
  process.exitCode = 1;
} else {
  let names: string[] = [];
  try {
    names = readdirSync(directory).filter((name) => name.toLowerCase().endsWith('.sql')).sort();
  } catch {
    names = [];
  }
  if (names.length === 0) {
    console.log(errorCommand(`No .sql migration files found in ${directory}. Set the migrations input to your migrations folder.`));
    process.exitCode = 1;
  } else {
    const files = names.map((name) => {
      const text = readFileSync(join(directory, name), 'utf8');
      return { name, size: Buffer.byteLength(text), text };
    });
    const result = runCiCheck(files, { failOn, directory });
    for (const line of result.annotations) console.log(line);
    const { high, medium, low } = result.counts;
    finish(
      result.summary,
      { high: String(high), medium: String(medium), low: String(low), total: String(result.findings.length) },
      result.failed,
    );
  }
}
