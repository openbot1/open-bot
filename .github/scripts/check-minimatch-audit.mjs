import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const GHSA = 'GHSA-g3hv-75wg-m249';

export function summarizeNpmAuditReport(report) {
  const counts = report?.metadata?.vulnerabilities;
  const vulnerabilities = report?.vulnerabilities;
  if (!counts || !Number.isInteger(counts.total) || !vulnerabilities || typeof vulnerabilities !== 'object' || Array.isArray(vulnerabilities)) {
    throw new Error('npm audit did not produce a complete JSON vulnerability report');
  }
  const minimatch = vulnerabilities.minimatch ?? null;
  const advisories = Array.isArray(minimatch?.via) ? minimatch.via : [];
  const scopedAdvisory = advisories.find((entry) => typeof entry === 'object' && (entry.url?.includes(GHSA) || entry.source?.toString() === GHSA));
  if (scopedAdvisory) throw new Error(`npm audit reports ${GHSA} for minimatch: ${JSON.stringify({ advisory: scopedAdvisory, nodes: minimatch.nodes ?? [] })}`);
  return {
    counts: { info: counts.info ?? 0, low: counts.low ?? 0, moderate: counts.moderate ?? 0, high: counts.high ?? 0, critical: counts.critical ?? 0, total: counts.total },
    minimatchAdvisory: null,
  };
}

function run() {
  const reportPath = process.argv[2];
  const auditStatus = Number(process.argv[3]);
  if (!reportPath) throw new Error('Usage: node check-minimatch-audit.mjs <npm-audit.json> <npm-audit-exit-code>');
  if (![0, 1].includes(auditStatus)) throw new Error(`npm audit exited unexpectedly with status ${auditStatus}`);
  const report = JSON.parse(readFileSync(reportPath, 'utf8'));
  const summary = summarizeNpmAuditReport(report);
  const line = [
    `minimatch audit guard: no ${GHSA} advisory for minimatch.`,
    `Whole-tree npm audit: ${summary.counts.total} advisory entries`,
    `(info ${summary.counts.info}, low ${summary.counts.low}, moderate ${summary.counts.moderate}, high ${summary.counts.high}, critical ${summary.counts.critical}).`,
    'This focused guard does not mark other dependency advisories as resolved.',
  ].join(' ');
  process.stdout.write(`${line}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { run(); }
  catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
