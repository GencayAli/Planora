// Runs the real exported app in an isolated, synthetic Chrome profile.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const profile = mkdtempSync(join(tmpdir(), 'planora-2b2a-'));
const webPort = '47185';
const cdpPort = '9251';
const env = { ...process.env, PLANORA_WEB_PORT: webPort, PLANORA_CDP_PORT: cdpPort };
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const server = spawn(process.execPath, ['verification/calendar/serve-expo-dist.mjs'], {
  cwd: root,
  env,
  stdio: 'ignore',
  windowsHide: true,
});
const chrome = spawn(
  chromePath,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${profile}`,
    `http://127.0.0.1:${webPort}/`,
  ],
  { cwd: root, env, stdio: 'ignore', windowsHide: true },
);

async function waitFor(url) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // Wait for the local process to bind.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Local test endpoint did not start: ${url}`);
}

async function run(mode) {
  const child = spawn(
    process.execPath,
    ['verification/calendar/storage-ownership-acceptance.mjs', mode],
    {
      cwd: root,
      env,
      stdio: 'inherit',
      windowsHide: true,
    },
  );
  const code = await new Promise((resolve) => child.on('exit', resolve));
  if (code !== 0) throw new Error(`Ownership acceptance ${mode} failed (${code})`);
}

try {
  await waitFor(`http://127.0.0.1:${webPort}/`);
  await waitFor(`http://127.0.0.1:${cdpPort}/json/version`);
  await run('primary');
  await run('restart');
} finally {
  const closing = spawn(process.execPath, ['verification/calendar/close-web-browser.mjs'], {
    cwd: root,
    env,
    stdio: 'ignore',
    windowsHide: true,
  });
  await new Promise((resolve) => closing.on('exit', resolve));
  chrome.kill();
  server.kill();
  await new Promise((resolve) => setTimeout(resolve, 500));
  if (profile.startsWith(tmpdir() + '\\')) rmSync(profile, { recursive: true, force: true });
}
