import { buildClientReportDocument } from './clientReport';
import { parseMigrationFiles } from './sqlImport';
import type { MigrationFileInput } from './types';

/** Fixed inputs for the committed sample report, so regenerating it is byte-for-byte stable. */
export const SAMPLE_REPORT = {
  examplesDir: 'examples/vulnerable-demo/migrations',
  outputPath: 'docs/sample-report/notely-client-report.html',
  clientName: 'Notely (fictional sample client)',
  preparedBy: 'RLSpect Studio',
  reportDate: '2026-12-13',
  note: 'Sample report. Notely is a fictional notes app whose schema was written with deliberate mistakes; the files are in examples/vulnerable-demo in the RLSpect Studio repository.',
} as const;

export function buildSampleReport(files: MigrationFileInput[]): string {
  const { inventory, errors } = parseMigrationFiles(files);
  if (!inventory) throw new Error(`Sample migrations could not be parsed: ${errors.join('; ')}`);
  return buildClientReportDocument({
    inventory,
    clientName: SAMPLE_REPORT.clientName,
    preparedBy: SAMPLE_REPORT.preparedBy,
    reportDate: SAMPLE_REPORT.reportDate,
    note: SAMPLE_REPORT.note,
  });
}
