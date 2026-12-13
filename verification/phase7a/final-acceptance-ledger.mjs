// Verification only. Keep the 2026-12-07 ledger as historical evidence.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const source = 'verification/phase7a/matrix-7a14-result-2026-12-10T21-28-41-673Z.json';
const output = 'verification/phase7a/final-acceptance-225-ledger-2026-12-10.csv';
const matrix = JSON.parse(fs.readFileSync(path.join(root, source), 'utf8'));
const reviewed = new Map();
for (const theme of ['digital-workspace', 'elegant-planner']) {
  for (const viewport of ['360x640', '390x844']) {
    for (const destination of ['dashboard', 'calendar', 'notes', 'tasks', 'settings']) {
      reviewed.set(`${theme}/de/${viewport}/${destination}`, [
        'CODEX OBSERVED PASS',
        'Current-build rendered screenshot directly inspected; German phone navigation is readable, with no arbitrary midword split or clipped focus target.',
      ]);
    }
  }
}
for (const viewport of ['360x640', '1280x800', '1920x1080']) {
  reviewed.set(`modern-minimal/de/${viewport}/settings`, [
    'FAIL',
    'Current-build screenshot directly inspected: Modern Minimal sidebar/bottom navigation splits Einstellungen midword before its final n.',
  ]);
}
for (const id of [
  'modern-minimal/en/390x844/dashboard',
  'modern-minimal/tr/360x640/notes',
  'elegant-planner/tr/768x1024/notes',
  'digital-workspace/tr/390x844/tasks',
  'digital-workspace/en/1920x1080/calendar',
  'modern-minimal/de/390x844/settings',
  'modern-minimal/de/390x844/calendar',
  'modern-minimal/de/360x640/tasks',
]) {
  reviewed.set(id, [
    'CODEX OBSERVED PASS',
    'Current-build rendered screenshot directly inspected; visible content, navigation and focus treatment are readable in this cell.',
  ]);
}

if (matrix.buildIdentity !== 'planora-shell-170ea1015122' || matrix.cells.length !== 225)
  throw new Error('Unexpected matrix source or build');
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
    bytes.length < 24 ||
    bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
    bytes.readUInt32BE(16) !== cell.width ||
    bytes.readUInt32BE(20) !== cell.height
  )
    throw new Error(`Missing or mismatched evidence: ${cell.id}`);
  const [review, note] = reviewed.get(cell.id) ?? [
    'UNVERIFIED',
    'Individual screenshot not inspected; objective cell checks passed under the approved risk-based policy.',
  ];
  const formal = review === 'FAIL' ? 'FAIL' : 'AUTOMATED PASS';
  return [cell.id, cell.tier, 'AUTOMATED PASS', review, formal, cell.screenshot, note];
});
if (new Set(rows.map((row) => row[0])).size !== 225) throw new Error('Duplicate matrix cell');
fs.writeFileSync(
  path.join(root, output),
  [header, ...rows].map((row) => row.map(quote).join(',')).join('\n') + '\n',
);
process.stdout.write(
  `${rows.length} cells; 225 PNGs validated; ${reviewed.size} screenshots inspected; ` +
    `${rows.filter((row) => row[4] === 'FAIL').length} visual FAIL.\n`,
);
