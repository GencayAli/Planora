// Verification only. Keep earlier build ledgers and screenshot judgments intact.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const source = 'verification/phase7a/matrix-7a14-result-2026-12-11T20-40-15-815Z.json';
const output = 'verification/phase7a/navigation-correction-225-ledger-2026-12-11.csv';
const matrix = JSON.parse(fs.readFileSync(path.join(root, source), 'utf8'));
const reviewed = new Set([
  'modern-minimal/de/360x640/settings',
  'modern-minimal/de/1280x800/settings',
  'modern-minimal/de/1920x1080/settings',
  'digital-workspace/de/360x640/settings',
  'elegant-planner/de/360x640/settings',
  'modern-minimal/tr/360x640/tasks',
  'digital-workspace/tr/390x844/notes',
  'elegant-planner/en/768x1024/calendar',
  'modern-minimal/en/390x844/dashboard',
  'digital-workspace/en/1920x1080/calendar',
  'elegant-planner/tr/1280x800/tasks',
  'modern-minimal/de/390x844/calendar',
  'digital-workspace/de/1280x800/calendar',
  'elegant-planner/tr/360x640/notes',
  'modern-minimal/de/768x1024/settings',
]);

if (
  matrix.buildIdentity !== 'planora-shell-6d6a46267824' ||
  matrix.cells.length !== 225 ||
  matrix.assertionTotals.passed !== 3375 ||
  matrix.assertionTotals.failed !== 0
)
  throw new Error('Unexpected matrix source or result');
const quote = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`;
const header = [
  'cell',
  'tier',
  'automated',
  'screenshot_review',
  'formal_acceptance',
  'screenshot',
  'note',
];
const rows = matrix.cells.map((cell) => {
  const screenshot = path.join(root, cell.screenshot);
  const bytes = fs.readFileSync(screenshot);
  if (
    !cell.automatedPass ||
    cell.measurement.midwordNavWraps.length ||
    cell.measurement.clippedText.length ||
    bytes.length < 24 ||
    bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
    bytes.readUInt32BE(16) !== cell.width ||
    bytes.readUInt32BE(20) !== cell.height
  )
    throw new Error(`Missing or mismatched evidence: ${cell.id}`);
  const observed = reviewed.has(cell.id);
  return [
    cell.id,
    cell.tier,
    'AUTOMATED PASS',
    observed ? 'CODEX OBSERVED PASS' : 'UNVERIFIED',
    'AUTOMATED PASS',
    cell.screenshot,
    observed
      ? 'Current-build rendered screenshot directly inspected: navigation labels, selected state and visible focus are readable without clipping or overlap.'
      : 'Individual screenshot not inspected; objective cell checks passed under the approved risk-based policy.',
  ];
});
if (new Set(rows.map((row) => row[0])).size !== 225) throw new Error('Duplicate matrix cell');
if (reviewed.size !== rows.filter((row) => row[3] === 'CODEX OBSERVED PASS').length)
  throw new Error('Reviewed screenshot missing from matrix');
fs.writeFileSync(
  path.join(root, output),
  [header, ...rows].map((row) => row.map(quote).join(',')).join('\n') + '\n',
);
process.stdout.write(
  `${rows.length} cells; 225 PNGs validated; ${reviewed.size} directly inspected.\n`,
);
