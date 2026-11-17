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
    name: 'example',
    severity,
    isDirect: false,
    via: [{ source: 1, title: 'Example advisory', url: 'https://example.test/1' }],
    effects: [],
    range: '<1.0.0',
    nodes: ['node_modules/example'],
    fixAvailable: { name: 'example', version: '2.0.0', isSemVerMajor: true },
    ...overrides,
  };
}

function reportWith(entries) {
  const counts = { info: 0, low: 0, moderate: 0, high: 0, critical: 0 };
  const vulnerabilities = {};
  for (const [name, value] of Object.entries(entries)) {
    vulnerabilities[name] = { ...value, name };
    counts[value.severity] += 1;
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
