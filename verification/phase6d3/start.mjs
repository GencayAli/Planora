import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const route = join(root, 'src/app/phase6d3-verify.tsx');
const memoryRoute = join(root, 'src/app/phase6d3-memory.tsx');
const output = join(root, 'verification/phase6d3/.web-build');
const url = 'http://127.0.0.1:47663/phase6d3-verify';
const routes = [route];
if (process.argv.includes('--memory-build-only')) routes.push(memoryRoute);
if (routes.some((path) => existsSync(path)))
  throw new Error('Temporary verification route already exists; refusing to replace it');
let server;
let chrome;
let profile;
let stopping = false;
async function waitForServer() {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* starting */
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Verification server unavailable at ${url}`);
}
function cleanProfile() {
  if (!profile || !existsSync(profile)) return;
  const resolved = realpathSync(profile);
  const temp = realpathSync(tmpdir());
  if (!resolved.startsWith(temp + sep))
    throw new Error('Disposable profile is outside temp directory');
  try {
    rmSync(resolved, { recursive: true, force: true });
  } catch {
    console.log(`Delete the closed disposable profile manually: ${resolved}`);
  }
}
try {
  writeFileSync(
    route,
    "export { default } from '../../verification/phase6d3/BackupVerificationScreen';\n",
  );
  if (routes.includes(memoryRoute))
    writeFileSync(
      memoryRoute,
      "export { default } from '../../verification/phase6d3/MemoryProbe';\n",
    );
  const build = spawnSync(
    'npm.cmd',
    ['exec', '--', 'expo', 'export', '--platform', 'web', '--output-dir', output],
    { cwd: root, shell: true, stdio: 'inherit', windowsHide: true },
  );
  if (build.status !== 0) throw new Error(`Verification export failed: ${build.status}`);
} finally {
  for (const path of routes) rmSync(path, { force: true });
}
const env = { ...process.env, PLANORA_WEB_DIST: output, PLANORA_WEB_PORT: '47663' };
const shell = spawnSync(process.execPath, ['scripts/generate-service-worker.mjs'], {
  cwd: root,
  env,
  stdio: 'inherit',
  windowsHide: true,
});
if (shell.status !== 0) throw new Error('Verification offline shell generation failed');
if (process.argv.includes('--build-only') || process.argv.includes('--memory-build-only')) {
  console.log(`Verification export ready at ${output}`);
} else {
  profile = mkdtempSync(join(tmpdir(), 'planora-phase6d3-human-'));
  if (process.argv.includes('--prompt-save-dialog')) {
    const defaults = join(profile, 'Default');
    const downloads = join(profile, 'manual-downloads');
    mkdirSync(defaults);
    mkdirSync(downloads);
    writeFileSync(
      join(defaults, 'Preferences'),
      JSON.stringify({
        download: {
          default_directory: downloads,
          directory_upgrade: true,
          prompt_for_download: true,
        },
      }),
    );
    console.log(`Disposable download fallback folder: ${downloads}`);
    console.log(
      'Requested a save location dialog in this disposable profile; Chrome policy may override it.',
    );
  }
  server = spawn(process.execPath, ['verification/calendar/serve-expo-dist.mjs'], {
    cwd: root,
    env,
    stdio: 'inherit',
    windowsHide: true,
  });
  await waitForServer();
  const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  if (!existsSync(chromePath)) throw new Error(`Chrome not found at ${chromePath}`);
  chrome = spawn(
    chromePath,
    [`--user-data-dir=${profile}`, '--no-first-run', '--new-window', url],
    { cwd: root, stdio: 'ignore' },
  );
  chrome.on('exit', () => {
    if (stopping) {
      cleanProfile();
      process.exit(0);
    }
    console.log(
      `Chrome closed. To restart in the same profile, open Chrome with --user-data-dir="${profile}" and ${url}`,
    );
  });
  console.log(`Verification URL: ${url}`);
  console.log(`Disposable Chrome profile: ${profile}`);
  console.log('Use synthetic records only. Close Chrome, then press Ctrl+C to stop the server.');
  const stop = () => {
    if (stopping) return;
    stopping = true;
    server?.kill();
    if (chrome?.exitCode === null)
      console.log('Close the disposable Chrome window to finish cleanup.');
    else {
      cleanProfile();
      process.exit(0);
    }
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  server.on('exit', (code) => {
    if (!stopping) {
      console.log(`Verification server stopped (${code}). Close the disposable Chrome window.`);
      stopping = true;
      if (chrome?.exitCode !== null) {
        cleanProfile();
        process.exit(code ?? 0);
      }
    }
  });
}
