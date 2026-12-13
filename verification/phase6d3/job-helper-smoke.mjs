import { spawn } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const profile = mkdtempSync(join(tmpdir(), 'planora-phase6d3-job-smoke-'));
const helper = spawn(
  'dotnet',
  [
    join(root, '.tooling/phase6d3-job/JobProof.dll'),
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    profile,
    '9475',
  ],
  { cwd: root, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true },
);
let output = '';
let stderr = '';
helper.stdout.on('data', (data) => {
  output += String(data);
  for (;;) {
    const index = output.indexOf('\n');
    if (index < 0) break;
    const line = output.slice(0, index).trim();
    output = output.slice(index + 1);
    if (line) console.log(line);
    try {
      const event = JSON.parse(line);
      if (event.kind === 'resumed') setTimeout(() => helper.stdin.write('stop\n'), 3000);
    } catch {
      // Compiler/runtime output is not a Job event.
    }
  }
});
helper.stderr.on('data', (data) => (stderr += String(data)));
const timer = setTimeout(() => helper.stdin.write('stop\n'), 10000);
const exit = await new Promise((resolveExit) => helper.on('exit', (code) => resolveExit(code)));
clearTimeout(timer);
const resolved = realpathSync(profile);
const temp = realpathSync(tmpdir());
if (resolved.startsWith(temp + sep)) rmSync(resolved, { recursive: true, force: true });
if (stderr.trim()) console.error(stderr.slice(-2000));
process.exitCode = exit ?? 1;
