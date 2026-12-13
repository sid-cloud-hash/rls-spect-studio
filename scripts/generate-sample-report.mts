// Regenerates the committed sample client report from the fictional vulnerable schema.
// Usage: npm run report:sample   (commit the result; a test fails on drift)
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { SAMPLE_REPORT, buildSampleReport } from '../src/lib/sampleReport';

const names = readdirSync(SAMPLE_REPORT.examplesDir)
  .filter((name) => name.endsWith('.sql'))
  .sort();
const files = names.map((name) => {
  const text = readFileSync(`${SAMPLE_REPORT.examplesDir}/${name}`, 'utf8');
  return { name, size: Buffer.byteLength(text), text };
});
mkdirSync(dirname(SAMPLE_REPORT.outputPath), { recursive: true });
writeFileSync(SAMPLE_REPORT.outputPath, buildSampleReport(files));
console.log(`Wrote ${SAMPLE_REPORT.outputPath} from ${files.length} files.`);
