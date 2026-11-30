import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readAuditReport, validateAuditReport } from './dependency-audit-summary.mjs';

const CLEAN = {
  auditReportVersion: 2,
  vulnerabilities: {},
  metadata: {
    vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 },
  },
};

function finding(severity, overrides = {}) {
  return {
    severity,
    isDirect: false,
    via: [
      {
        source: 1,
        name: 'example',
        dependency: 'example',
        title: 'Example advisory',
        url: 'https://example.test/1',
        severity,
        cwe: ['CWE-22'],
        cvss: { score: 5.9, vectorString: 'CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:N/A:N' },
        range: '<1.0.0',
      },
    ],
    effects: [],
    range: '<1.0.0',
    nodes: ['node_modules/example'],
    fixAvailable: { name: 'example', version: '2.0.0', isSemVerMajor: true },
    ...overrides,
  };
}

function reportWith(entries) {
  const counts = { info: 0, low: 0, moderate: 0, high: 0, critical: 0 };
  const vulnerabilities = Object.create(null);
  for (const [name, value] of Object.entries(entries)) {
    vulnerabilities[name] = { ...value, name };
    if (value.severity === 'info') counts.info += 1;
    else if (value.severity === 'low') counts.low += 1;
    else if (value.severity === 'moderate') counts.moderate += 1;
    else if (value.severity === 'high') counts.high += 1;
    else counts.critical += 1;
  }
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  return { auditReportVersion: 2, vulnerabilities, metadata: { vulnerabilities: { ...counts, total } } };
}

const FINDINGS = reportWith({ example: finding('moderate') });

test('accepts a clean report with exit status 0', () => {
  const result = validateAuditReport(CLEAN, { exitStatus: 0 });
  assert.equal(result.ok, true);
  assert.equal(result.counts.total, 0);
});

test('accepts a report with findings and exit status 1', () => {
  const result = validateAuditReport(FINDINGS, { exitStatus: 1 });
  assert.equal(result.ok, true);
  assert.equal(result.counts.total, 1);
  assert.equal(result.counts.moderate, 1);
  assert.deepEqual(result.findings.map(([name]) => name), ['example']);
});

test('preserves special object keys in generated audit fixtures', () => {
  const entries = Object.fromEntries([
    ['__proto__', finding('high')],
    ['constructor', finding('low')],
  ]);
  const report = JSON.parse(JSON.stringify(reportWith(entries)));
  const result = validateAuditReport(report, { exitStatus: 1 });

  assert.equal(result.ok, true, result.problem);
  assert.deepEqual(result.findings.map(([name]) => name), ['__proto__', 'constructor']);
  assert.equal(result.counts.high, 1);
  assert.equal(result.counts.low, 1);
});

test('rejects an npm registry error object instead of reporting zero findings', () => {
  const registryError = { error: { code: 'ECONNRESET', summary: 'registry request failed' } };
  const result = validateAuditReport(registryError, { exitStatus: 0 });
  assert.equal(result.ok, false);
  assert.match(result.problem, /error object/i);
  assert.match(result.problem, /ECONNRESET/);
  assert.equal(result.counts, undefined);
});

test('rejects a report with missing metadata.vulnerabilities', () => {
  const report = { auditReportVersion: 2, vulnerabilities: {}, metadata: {} };
  const result = validateAuditReport(report, { exitStatus: 0 });
  assert.equal(result.ok, false);
  assert.match(result.problem, /metadata\.vulnerabilities/i);

  const noMetadata = { auditReportVersion: 2, vulnerabilities: {} };
  assert.equal(validateAuditReport(noMetadata, { exitStatus: 0 }).ok, false);
});

test('rejects a report with a missing severity count', () => {
  const report = structuredClone(CLEAN);
  delete report.metadata.vulnerabilities.high;
  const result = validateAuditReport(report, { exitStatus: 0 });
  assert.equal(result.ok, false);
  assert.match(result.problem, /high/);
  assert.match(result.problem, /non-negative integer/);
});

test('rejects negative and non-integer vulnerability counts', () => {
  const negative = structuredClone(CLEAN);
  negative.metadata.vulnerabilities.moderate = -1;
  assert.equal(validateAuditReport(negative, { exitStatus: 1 }).ok, false);

  const fractional = structuredClone(CLEAN);
  fractional.metadata.vulnerabilities.total = 0.5;
  assert.equal(validateAuditReport(fractional, { exitStatus: 0 }).ok, false);

  const stringCount = structuredClone(CLEAN);
  stringCount.metadata.vulnerabilities.total = '0';
  assert.equal(validateAuditReport(stringCount, { exitStatus: 0 }).ok, false);
});

test('rejects a total that disagrees with the severity counts', () => {
  const report = structuredClone(FINDINGS);
  report.metadata.vulnerabilities.total = 3;
  const result = validateAuditReport(report, { exitStatus: 1 });
  assert.equal(result.ok, false);
  assert.match(result.problem, /does not equal the severity sum/i);
});

test('rejects vulnerabilities that are missing or structurally malformed', () => {
  const missing = { auditReportVersion: 2, metadata: structuredClone(CLEAN).metadata };
  assert.equal(validateAuditReport(missing, { exitStatus: 0 }).ok, false);

  const array = { ...structuredClone(CLEAN), vulnerabilities: [] };
  assert.equal(validateAuditReport(array, { exitStatus: 0 }).ok, false);

  const notObject = { ...structuredClone(FINDINGS), vulnerabilities: { example: 'moderate' } };
  assert.equal(validateAuditReport(notObject, { exitStatus: 1 }).ok, false);

  const badSeverity = { ...structuredClone(FINDINGS), vulnerabilities: { example: finding('urgent') } };
  assert.equal(validateAuditReport(badSeverity, { exitStatus: 1 }).ok, false);

  const noVia = { ...structuredClone(FINDINGS), vulnerabilities: { example: finding('moderate', { via: 'x' }) } };
  assert.equal(validateAuditReport(noVia, { exitStatus: 1 }).ok, false);

  const badNodes = {
    ...structuredClone(FINDINGS),
    vulnerabilities: { example: finding('moderate', { nodes: [1] }) },
  };
  assert.equal(validateAuditReport(badNodes, { exitStatus: 1 }).ok, false);
});

test('rejects a report whose detail count disagrees with the total', () => {
  const report = structuredClone(FINDINGS);
  report.metadata.vulnerabilities = { info: 0, low: 0, moderate: 2, high: 0, critical: 0, total: 2 };
  const result = validateAuditReport(report, { exitStatus: 1 });
  assert.equal(result.ok, false);
  assert.match(result.problem, /details/i);
});

test('rejects exit status 0 that contradicts a non-zero vulnerability total', () => {
  const result = validateAuditReport(FINDINGS, { exitStatus: 0 });
  assert.equal(result.ok, false);
  assert.match(result.problem, /exited 0/i);
});

test('rejects exit status 1 with no vulnerability findings', () => {
  const result = validateAuditReport(CLEAN, { exitStatus: 1 });
  assert.equal(result.ok, false);
  assert.match(result.problem, /exited 1/i);
});

test('rejects command failures and non-integer exit statuses', () => {
  assert.equal(validateAuditReport(CLEAN, { exitStatus: 2 }).ok, false);
  assert.equal(validateAuditReport(CLEAN, { exitStatus: -1 }).ok, false);
  assert.equal(validateAuditReport(CLEAN, { exitStatus: '0' }).ok, false);
});

test('rejects malformed or unreadable JSON', () => {
  const directory = mkdtempSync(join(tmpdir(), 'rls-audit-test-'));
  const malformed = join(directory, 'malformed.json');
  writeFileSync(malformed, '{"error": "truncated"');
  const malformedResult = readAuditReport(malformed, 0);
  assert.equal(malformedResult.ok, false);
  assert.match(malformedResult.problem, /not valid JSON/i);

  const missing = readAuditReport(join(directory, 'absent.json'), 0);
  assert.equal(missing.ok, false);
  assert.match(missing.problem, /could not be read/i);
});

test('the synthetic registry error cannot become a successful clean report', () => {
  const directory = mkdtempSync(join(tmpdir(), 'rls-audit-test-'));
  const file = join(directory, 'audit-full.json');
  writeFileSync(file, JSON.stringify({ error: { code: 'ECONNRESET', summary: 'registry request failed' } }));

  const result = readAuditReport(file, 0);
  assert.equal(result.ok, false);
  assert.match(result.problem, /error object/i);
  assert.equal(result.findings, undefined);
});

function advisory(name, severity, overrides = {}) {
  return {
    source: 1193684,
    name,
    dependency: name,
    title: `${name} advisory`,
    url: `https://example.test/${name}`,
    severity,
    cwe: ['CWE-22'],
    cvss: {
      score: 5.9,
      vectorString: 'CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:N/A:N',
    },
    range: '>=1.0.0 <2.0.0',
    ...overrides,
  };
}

function withCounts(report, counts) {
  report.metadata.vulnerabilities = counts;
  return report;
}

test('rejects a critical detail that metadata reports as moderate', () => {
  const report = withCounts(reportWith({ example: finding('critical') }), {
    info: 0,
    low: 0,
    moderate: 1,
    high: 0,
    critical: 0,
    total: 1,
  });

  const result = validateAuditReport(report, { exitStatus: 1 });
  assert.equal(result.ok, false);
  assert.match(result.problem, /severity-count mismatch/i);
  assert.match(result.problem, /critical/);
});

test('rejects two swapped severity buckets while the total is unchanged', () => {
  const report = withCounts(
    reportWith({ alpha: finding('high'), beta: finding('moderate') }),
    { info: 0, low: 0, moderate: 1, high: 0, critical: 1, total: 2 },
  );

  const result = validateAuditReport(report, { exitStatus: 1 });
  assert.equal(result.ok, false);
  assert.match(result.problem, /severity-count mismatch/i);
  assert.match(result.problem, /high/);
});

test('accepts a report where all five severity buckets match the details', () => {
  const report = reportWith({
    infoPkg: finding('info'),
    lowPkg: finding('low'),
    moderatePkg: finding('moderate'),
    highPkg: finding('high'),
    criticalPkg: finding('critical'),
  });

  const result = validateAuditReport(report, { exitStatus: 1 });
  assert.equal(result.ok, true);
  assert.deepEqual(result.counts, {
    info: 1,
    low: 1,
    moderate: 1,
    high: 1,
    critical: 1,
    total: 5,
  });
});

test('rejects a missing, non-integer or unsupported auditReportVersion', () => {
  const missing = structuredClone(CLEAN);
  delete missing.auditReportVersion;
  assert.match(validateAuditReport(missing, { exitStatus: 0 }).problem, /auditReportVersion/);

  const stringVersion = { ...structuredClone(CLEAN), auditReportVersion: '2' };
  assert.match(validateAuditReport(stringVersion, { exitStatus: 0 }).problem, /auditReportVersion/);

  const futureVersion = { ...structuredClone(CLEAN), auditReportVersion: 3 };
  const result = validateAuditReport(futureVersion, { exitStatus: 0 });
  assert.equal(result.ok, false);
  assert.match(result.problem, /auditReportVersion/);
  assert.match(result.problem, /2/);
});

test('rejects a vulnerability name that disagrees with its object key', () => {
  const report = structuredClone(FINDINGS);
  report.vulnerabilities.example.name = 'other-package';
  const result = validateAuditReport(report, { exitStatus: 1 });
  assert.equal(result.ok, false);
  assert.match(result.problem, /object key/i);
});

test('rejects a missing or non-boolean isDirect', () => {
  const missing = structuredClone(FINDINGS);
  delete missing.vulnerabilities.example.isDirect;
  assert.match(validateAuditReport(missing, { exitStatus: 1 }).problem, /isDirect/);

  const stringValue = structuredClone(FINDINGS);
  stringValue.vulnerabilities.example.isDirect = 'false';
  assert.match(validateAuditReport(stringValue, { exitStatus: 1 }).problem, /isDirect/);
});

test('rejects malformed advisory objects inside via', () => {
  const badUrl = reportWith({
    example: finding('moderate', { via: [advisory('example', 'moderate', { url: 42 })] }),
  });
  assert.match(validateAuditReport(badUrl, { exitStatus: 1 }).problem, /via/);

  const badSeverity = reportWith({
    example: finding('moderate', { via: [advisory('example', 'moderate', { severity: 'urgent' })] }),
  });
  assert.match(validateAuditReport(badSeverity, { exitStatus: 1 }).problem, /severity/);

  const badCvss = reportWith({
    example: finding('moderate', { via: [advisory('example', 'moderate', { cvss: 'CVSS:3.1' })] }),
  });
  assert.match(validateAuditReport(badCvss, { exitStatus: 1 }).problem, /cvss/);

  const nonObject = reportWith({ example: finding('moderate', { via: [42] }) });
  assert.match(validateAuditReport(nonObject, { exitStatus: 1 }).problem, /via/);
});

test('accepts string dependency names inside via', () => {
  const report = reportWith({ example: finding('moderate', { via: ['vite', 'esbuild'] }) });
  const result = validateAuditReport(report, { exitStatus: 1 });
  assert.equal(result.ok, true);
});

test('accepts a real-world-shaped package with multiple advisories', () => {
  const report = reportWith({
    '@vitest/mocker': finding('moderate', {
      isDirect: false,
      via: [
        advisory('@vitest/mocker', 'moderate', {
          source: 1193684,
          title: 'Path traversal via redirect mock',
          url: 'https://github.com/advisories/GHSA-82fw-gwwq-j7x9',
          range: '>=2.1.0 <4.1.11',
        }),
        advisory('@vitest/mocker', 'moderate', {
          source: 1193685,
          title: 'Code injection via manual mock registration',
          url: 'https://github.com/advisories/GHSA-qxg6-89mg-rqv8',
          range: '<=4.1.11',
        }),
        'vite',
      ],
      effects: ['vite'],
      range: '<=4.1.11',
      nodes: ['node_modules/@vitest/mocker', 'node_modules/vitest/node_modules/@vitest/mocker'],
      fixAvailable: { name: 'vitest', version: '4.1.12', isSemVerMajor: true },
    }),
  });

  const result = validateAuditReport(report, { exitStatus: 1 });
  assert.equal(result.ok, true, result.problem);
  assert.equal(result.findings.length, 1);
});

test('accepts the Phase 6.5.1 full and production-only report structures', () => {
  const full = reportWith({
    '@vitest/mocker': finding('moderate', {
      via: [advisory('@vitest/mocker', 'moderate'), 'vite'],
      range: '<=4.1.11',
    }),
    esbuild: finding('moderate', {
      via: [advisory('esbuild', 'moderate')],
      range: '<=0.24.2',
      fixAvailable: { name: 'vite', version: '8.3.8', isSemVerMajor: true },
    }),
    'react-router': finding('moderate', {
      via: [
        advisory('react-router', 'moderate', { range: '>=6.0.0 <7.18.0' }),
        advisory('react-router', 'moderate', { range: '>=6.0.0 <7.18.0' }),
      ],
      range: '6.0.0 - 7.17.0',
      fixAvailable: { name: 'react-router-dom', version: '7.18.5', isSemVerMajor: true },
    }),
    'react-router-dom': finding('moderate', {
      isDirect: true,
      via: ['react-router'],
      range: '6.0.0-alpha.0 - 7.17.0',
      fixAvailable: { name: 'react-router-dom', version: '7.18.5', isSemVerMajor: true },
    }),
    tinypool: finding('critical', {
      via: [advisory('tinypool', 'critical'), advisory('tinypool', 'critical')],
      range: '<=2.1.1',
      effects: ['vitest'],
      fixAvailable: { name: 'vitest', version: '4.1.12', isSemVerMajor: true },
    }),
    vite: finding('high', {
      isDirect: true,
      via: [advisory('vite', 'high'), 'esbuild'],
      range: '<=6.4.3',
      effects: ['@vitest/mocker', 'vite-node', 'vitest'],
      fixAvailable: { name: 'vite', version: '8.3.8', isSemVerMajor: true },
    }),
    'vite-node': finding('moderate', {
      isDirect: true,
      via: ['vite'],
      range: '<=2.2.0-beta.2',
      effects: ['vitest'],
      fixAvailable: { name: 'vite-node', version: '6.0.0', isSemVerMajor: true },
    }),
    vitest: finding('critical', {
      isDirect: true,
      via: [advisory('vitest', 'critical'), '@vitest/mocker', 'tinypool', 'vite', 'vite-node'],
      range: '<=4.1.10',
      effects: ['@vitest/mocker', 'vite-node'],
      fixAvailable: { name: 'vitest', version: '4.1.12', isSemVerMajor: true },
    }),
  });

  const fullResult = validateAuditReport(full, { exitStatus: 1 });
  assert.equal(fullResult.ok, true, fullResult.problem);
  assert.deepEqual(fullResult.counts, {
    info: 0,
    low: 0,
    moderate: 5,
    high: 1,
    critical: 2,
    total: 8,
  });

  const production = reportWith({
    'react-router': finding('moderate', {
      via: [
        advisory('react-router', 'moderate', { range: '>=6.0.0 <7.18.0' }),
        advisory('react-router', 'moderate', { range: '>=6.0.0 <7.18.0' }),
      ],
      range: '6.0.0 - 7.17.0',
      fixAvailable: { name: 'react-router-dom', version: '7.18.5', isSemVerMajor: true },
    }),
    'react-router-dom': finding('moderate', {
      isDirect: true,
      via: ['react-router'],
      range: '6.0.0-alpha.0 - 7.17.0',
      fixAvailable: { name: 'react-router-dom', version: '7.18.5', isSemVerMajor: true },
    }),
  });

  const productionResult = validateAuditReport(production, { exitStatus: 1 });
  assert.equal(productionResult.ok, true, productionResult.problem);
  assert.deepEqual(productionResult.counts, {
    info: 0,
    low: 0,
    moderate: 2,
    high: 0,
    critical: 0,
    total: 2,
  });
});
