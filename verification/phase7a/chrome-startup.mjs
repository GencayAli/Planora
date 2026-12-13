import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const directory = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, ''));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'planora-phase7a-'));
const resultPath = path.join(directory, 'chrome-startup-result.json');
const portFile = path.join(profile, 'DevToolsActivePort');
const args = [
  '--headless=new',
  '--remote-debugging-port=0',
  `--user-data-dir=${profile}`,
  '--no-first-run',
  'about:blank',
];
let stderr = '';
let exitCode = null;
let spawnError = null;
let reachedCdp = false;
const startedAt = new Date().toISOString();
const child = spawn(chromePath, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
child.stderr?.on('data', (chunk) => {
  stderr += String(chunk).slice(0, 4000);
});
child.on('error', (error) => {
  spawnError = error.message;
});
child.on('exit', (code) => {
  exitCode = code;
});
for (let index = 0; index < 60; index++) {
  if (fs.existsSync(portFile)) {
    reachedCdp = true;
    break;
  }
  if (spawnError || exitCode !== null) break;
  await new Promise((resolve) => setTimeout(resolve, 200));
}
if (exitCode === null && !spawnError) {
  child.kill();
  await new Promise((resolve) => setTimeout(resolve, 500));
}
const evidence = {
  phase: '7A',
  startedAt,
  chromePath,
  args: args.map((arg) =>
    arg.startsWith('--user-data-dir=') ? '--user-data-dir=<disposable profile>' : arg,
  ),
  reachedCdp,
  exitCode,
  spawnError,
  stderr: stderr.slice(0, 8000),
};
fs.writeFileSync(resultPath, `${JSON.stringify(evidence, null, 2)}\n`);
const tempRoot = path.resolve(os.tmpdir()) + path.sep;
if (path.resolve(profile).startsWith(tempRoot)) {
  try {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  } catch {
    /* The evidence has no profile data; Windows may still hold a Chrome file. */
  }
}
process.stdout.write(`${reachedCdp ? 'READY' : 'BLOCKED'}: ${resultPath}\n`);
if (!reachedCdp) process.exitCode = 1;
