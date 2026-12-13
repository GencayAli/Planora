// Verification only. Reconcile current-build matrix evidence without promoting human criteria.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const source = 'verification/phase7a/matrix-7a14-result-2026-12-06T21-21-32-679Z.json';
const output = 'verification/phase7a/delegated-acceptance-225-ledger-2026-12-07.csv';
const matrix = JSON.parse(fs.readFileSync(path.join(root, source), 'utf8'));
const reviewed = new Map([
  [
    'modern-minimal/tr/360x640/notes',
    ['CODEX OBSERVED PASS', 'Visible notebook and navigation readable.'],
  ],
  [
    'elegant-planner/de/1280x800/tasks',
    ['CODEX OBSERVED PASS', 'Visible task and filters readable.'],
  ],
  [
    'modern-minimal/en/390x844/dashboard',
    ['CODEX OBSERVED PASS', 'Visible Today content and navigation readable.'],
  ],
  [
    'modern-minimal/de/390x844/calendar',
    [
      'CODEX OBSERVED PASS',
      'Saturday and Sunday headers are separate and do not overlap in the rendered screenshot and measured boxes.',
    ],
  ],
  [
    'modern-minimal/tr/1280x800/settings',
    ['CODEX OBSERVED PASS', 'Visible settings and selected options readable.'],
  ],
  [
    'elegant-planner/en/360x640/settings',
    ['CODEX OBSERVED PASS', 'Visible settings and navigation readable.'],
  ],
  [
    'elegant-planner/tr/768x1024/notes',
    ['CODEX OBSERVED PASS', 'Visible notebook and navigation readable.'],
  ],
  [
    'digital-workspace/en/1920x1080/calendar',
    ['CODEX OBSERVED PASS', 'Visible month and agenda readable.'],
  ],
  [
    'digital-workspace/de/360x640/notes',
    [
      'FAIL',
      'Einstellungen splits midword in phone navigation; confirmed by rendered screenshot and text-line geometry.',
    ],
  ],
  [
    'digital-workspace/de/390x844/calendar',
    ['FAIL', 'Einstellungen splits midword in phone navigation.'],
  ],
  [
    'elegant-planner/de/360x640/notes',
    ['FAIL', 'Einstellungen splits midword in phone navigation.'],
  ],
  [
    'elegant-planner/de/390x844/tasks',
    [
      'FAIL',
      'Einstellungen splits midword in phone navigation; confirmed by current-build rendered screenshot and text-line geometry.',
    ],
  ],
  [
    'elegant-planner/tr/360x640/settings',
    ['CODEX OBSERVED PASS', 'Turkish labels and selected theme remain visible.'],
  ],
  [
    'modern-minimal/de/360x640/tasks',
    ['CODEX OBSERVED PASS', 'Task, filters, and phone navigation remain readable.'],
  ],
  [
    'digital-workspace/tr/360x640/dashboard',
    ['CODEX OBSERVED PASS', 'Today counter/panel and Turkish phone navigation remain readable.'],
  ],
  [
    'modern-minimal/tr/390x844/calendar',
    ['CODEX OBSERVED PASS', 'Turkish weekday headings and agenda remain separated and readable.'],
  ],
  [
    'digital-workspace/tr/390x844/tasks',
    ['CODEX OBSERVED PASS', 'Visible task and filters readable.'],
  ],
]);

if (matrix.buildIdentity !== 'planora-shell-1353c34f1f02' || matrix.cells.length !== 225)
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
    'Individual screenshot not inspected; objective cell checks passed under the revised risk-based policy.',
  ];
  const sharedNarrowGermanRisk =
    cell.language === 'de' &&
    ['digital-workspace', 'elegant-planner'].includes(cell.theme) &&
    [360, 390].includes(cell.width);
  const formal = review === 'FAIL' ? 'FAIL' : sharedNarrowGermanRisk ? 'PARTIAL' : 'AUTOMATED PASS';
  return [cell.id, cell.tier, 'AUTOMATED PASS', review, formal, cell.screenshot, note];
});
if (new Set(rows.map((row) => row[0])).size !== 225) throw new Error('Duplicate matrix cell');
fs.writeFileSync(
  path.join(root, output),
  [header, ...rows].map((row) => row.map(quote).join(',')).join('\n') + '\n',
);
process.stdout.write(
  `${rows.length} cells; 225 PNGs validated; ${reviewed.size} screenshots inspected.\n`,
);
