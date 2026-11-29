// Isolated, read-only installed Web probe. It temporarily exposes the real root
// coordinator in the disposable build, then restores source before browser use.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import WebSocket from 'ws';

const root = resolve(import.meta.dirname, '../..');
const gatePath = join(root, 'src/storage/LiveMaintenanceGate.tsx');
const marker = '  useLayoutEffect(() => {';
const injection = `  useEffect(() => {
    const probe = window as unknown as { __planoraMaintenanceProbe?: LiveMaintenanceController };
    probe.__planoraMaintenanceProbe = controller.maintenance;
    return () => { delete probe.__planoraMaintenanceProbe; };
  }, [controller]);
`;
const profile = mkdtempSync(join(tmpdir(), 'planora-phase6c2c2d3-'));
const webPort = 47471;
const cdpPort = 9391;
const base = `http://127.0.0.1:${webPort}`;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let server;
let chrome;
const sockets = [];

async function buildProbe() {
  const original = readFileSync(gatePath, 'utf8');
  if (original.split(marker).length !== 2)
    throw new Error('Maintenance probe insertion point changed');
  try {
    writeFileSync(gatePath, original.replace(marker, injection + marker));
    await new Promise((resolve, reject) => {
      const build = spawn('cmd.exe', ['/d', '/s', '/c', 'npm run build:web'], {
        cwd: root,
        stdio: 'pipe',
        windowsHide: true,
      });
      let output = '';
      build.stdout.on('data', (part) => (output += part));
      build.stderr.on('data', (part) => (output += part));
      build.once('error', reject);
      build.once('exit', (code) =>
        code === 0 ? resolve() : reject(new Error(`Probe build failed: ${output.slice(-3000)}`)),
      );
    });
  } finally {
    writeFileSync(gatePath, original);
  }
}

async function untilFetch(url) {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // Startup.
    }
    await pause(100);
  }
  throw new Error(`Unavailable ${url}`);
}

async function connect(url) {
  const socket = new WebSocket(url);
  sockets.push(socket);
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  let id = 0;
  const pending = new Map();
  socket.on('message', (raw) => {
    const answer = JSON.parse(raw);
    const resolve = pending.get(answer.id);
    if (resolve) {
      pending.delete(answer.id);
      resolve(answer);
    }
  });
  return {
    command(method, params = {}) {
      return new Promise((resolve) => {
        const next = ++id;
        pending.set(next, resolve);
        socket.send(JSON.stringify({ id: next, method, params }));
      });
    },
  };
}

async function evaluate(page, expression) {
  const answer = await page.command('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (answer.result?.exceptionDetails)
    throw new Error(JSON.stringify(answer.result.exceptionDetails));
  return answer.result?.result?.value;
}

async function until(page, expression, label) {
  for (let i = 0; i < 120; i++) {
    if (await evaluate(page, expression)) return;
    await pause(150);
  }
  throw new Error(
    `Timed out ${label}: ${String(await evaluate(page, 'document.body.innerText')).slice(0, 500)}`,
  );
}

async function tab(path) {
  const target = await (
    await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: 'PUT' })
  ).json();
  const page = await connect(target.webSocketDebuggerUrl);
  await page.command('Runtime.enable');
  await page.command('Page.enable');
  await page.command('Page.navigate', { url: `${base}${path}` });
  return { page, target };
}

async function navigate(page, path) {
  const previous = await evaluate(page, 'performance.timeOrigin');
  await page.command('Page.navigate', { url: `${base}${path}` });
  await until(
    page,
    `performance.timeOrigin!==${previous} && !!window.__planoraMaintenanceProbe && !!document.querySelector('[data-testid="nav-settings"]')`,
    `${path} document navigation`,
  );
}

async function startChrome() {
  chrome = spawn(
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    { cwd: root, stdio: 'ignore', windowsHide: true },
  );
  await untilFetch(`http://127.0.0.1:${cdpPort}/json/version`);
}

async function stopChrome() {
  sockets.splice(0).forEach((socket) => socket.close());
  if (chrome?.exitCode === null) {
    const process = chrome;
    process.kill();
    await Promise.race([new Promise((resolve) => process.once('exit', resolve)), pause(3000)]);
  }
  chrome = undefined;
  await pause(200);
}

async function exercise(page, label) {
  await until(
    page,
    `!!window.__planoraMaintenanceProbe && !!document.querySelector('[data-testid="nav-settings"]')`,
    `${label} ready`,
  );
  if (label.startsWith('/') && (await evaluate(page, 'location.pathname')) !== label)
    throw new Error(`${label} route was not loaded`);
  await evaluate(
    page,
    `window.__oldLease=window.__planoraMaintenanceProbe.epoch.lease();
    window.__maintenanceRun=window.__planoraMaintenanceProbe.run(
      async db=>{ const row=await db.getFirstAsync('SELECT count(*) AS n FROM tasks_items');
        await new Promise(resolve=>window.__maintenanceRelease=resolve); return row.n; },
      async db=>{ await db.getFirstAsync('SELECT count(*) AS n FROM tasks_items'); }
    ); 'started'`,
  );
  await until(
    page,
    `window.__planoraMaintenanceProbe?.getSnapshot().phase==='executing' && !!window.__maintenanceRelease`,
    `${label} executing`,
  );
  const hidden = await evaluate(
    page,
    `document.body.innerText.includes('maintenance is in progress') && !document.querySelector('[data-testid="nav-settings"]')`,
  );
  if (!hidden) throw new Error(`${label} exposed a normal route during maintenance`);
  await evaluate(
    page,
    `history.pushState({}, '', '/tasks'); dispatchEvent(new PopStateEvent('popstate')); true`,
  );
  const bypass = await evaluate(page, `!!document.querySelector('[data-testid="nav-settings"]')`);
  if (bypass) throw new Error(`${label} navigation bypassed maintenance`);
  await evaluate(page, `window.__maintenanceRelease(); window.__maintenanceRun`);
  await until(
    page,
    `window.__planoraMaintenanceProbe?.getSnapshot().phase==='normal' && !!document.querySelector('[data-testid="nav-settings"]')`,
    `${label} remount`,
  );
  const oldRejected = await evaluate(
    page,
    `(() => { try { window.__oldLease.assertCurrent(); return false; } catch { return true; } })()`,
  );
  if (!oldRejected) throw new Error(`${label} old lease survived maintenance`);
  return { label, hidden, bypass, oldRejected };
}

async function click(page, id) {
  const found = await evaluate(
    page,
    `(() => { const node=document.querySelector('[data-testid="${id}"]'); if (!node) return false; node.click(); return true; })()`,
  );
  if (!found) throw new Error(`Missing ${id}`);
}

async function input(page, id, value) {
  const changed = await evaluate(
    page,
    `(() => { const node=document.querySelector('[data-testid="${id}"]'); if (!node) return false;
      const proto=node.tagName==='TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto,'value').set.call(node,${JSON.stringify(value)});
      node.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`,
  );
  if (!changed) throw new Error(`Missing input ${id}`);
}

async function createNote(page, kind, title) {
  await click(page, `new-${kind}`);
  await until(
    page,
    `!!document.querySelector('[data-testid="note-create-input"]')`,
    `${kind} form`,
  );
  await input(page, 'note-create-input', title);
  await click(page, 'note-create-save');
  await until(
    page,
    `!document.querySelector('[data-testid="note-create-input"]') && document.body.innerText.includes(${JSON.stringify(title)})`,
    `${kind} saved`,
  );
}

async function openNoteEditor(page) {
  await click(page, 'open-notebook');
  await until(page, `!!document.querySelector('[data-testid="open-section"]')`, 'section list');
  await click(page, 'open-section');
  await until(page, `!!document.querySelector('[data-testid="open-page"]')`, 'page list');
  await click(page, 'open-page');
  await click(page, 'open-editor');
  await until(page, `!!document.querySelector('[data-testid="note-text"]')`, 'Notes editor');
}

try {
  await buildProbe();
  server = spawn(process.execPath, ['verification/calendar/serve-expo-dist.mjs'], {
    cwd: root,
    env: { ...process.env, PLANORA_WEB_PORT: String(webPort) },
    stdio: 'ignore',
    windowsHide: true,
  });
  await untilFetch(base);
  await startChrome();
  const first = await tab('/');
  const page = first.page;
  const results = [];
  for (const path of ['/', '/calendar', '/notes', '/tasks', '/settings']) {
    if (path !== '/') await navigate(page, path);
    results.push(await exercise(page, path));
  }
  await page.command('Network.enable');
  await page.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  results.push(await exercise(page, 'offline'));
  await page.command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  await navigate(page, '/settings');
  await until(
    page,
    `!!document.querySelector('[data-testid="design-modern-minimal"]')`,
    'design selector',
  );
  for (const design of ['modern-minimal', 'elegant-planner', 'digital-workspace']) {
    await evaluate(
      page,
      `document.querySelector('[data-testid="design-${design}"]').click(); true`,
    );
    const selected =
      design === 'digital-workspace'
        ? `document.body.innerText.includes('WORKSPACE / SETTINGS')`
        : `document.querySelector('[data-testid="design-${design}"]')?.textContent?.includes('✓')`;
    await until(page, selected, `${design} selected`);
    results.push(await exercise(page, design));
    await navigate(page, '/settings');
    await until(page, selected, `${design} reload`);
  }
  await navigate(page, '/notes');
  await until(page, `!!document.querySelector('[data-testid="new-notebook"]')`, 'Notes library');
  await createNote(page, 'notebook', 'Maintenance Book');
  await click(page, 'open-notebook');
  await until(page, `!!document.querySelector('[data-testid="new-section"]')`, 'new section');
  await createNote(page, 'section', 'Maintenance Section');
  await click(page, 'open-section');
  await until(page, `!!document.querySelector('[data-testid="new-page"]')`, 'new page');
  await createNote(page, 'page', 'Maintenance Page');
  await click(page, 'open-page');
  await click(page, 'open-editor');
  await until(page, `!!document.querySelector('[data-testid="note-text"]')`, 'Notes editor');
  await input(page, 'note-text', 'Pending maintenance draft');
  await until(
    page,
    `document.querySelector('[data-testid="note-save-status"]')?.textContent !== 'Saved'`,
    'pending Notes edit',
  );
  results.push(await exercise(page, 'pending Notes autosave'));
  await navigate(page, '/notes');
  await until(page, `!!document.querySelector('[data-testid="open-notebook"]')`, 'saved notebook');
  await openNoteEditor(page);
  await until(
    page,
    `document.querySelector('[data-testid="note-text"]')?.value==='Pending maintenance draft'`,
    'maintenance draft persisted',
  );
  results.push({ label: 'Notes flush and remount', persisted: true });
  const waiting = await tab('/notes');
  await until(waiting.page, `document.body.innerText.includes('another tab')`, 'waiting owner');
  const waitingProbe = await evaluate(waiting.page, `!!window.__planoraMaintenanceProbe`);
  if (waitingProbe) throw new Error('Waiting tab mounted maintenance before owning storage');
  await fetch(`http://127.0.0.1:${cdpPort}/json/close/${first.target.id}`);
  await until(
    waiting.page,
    `!!window.__planoraMaintenanceProbe && !!document.querySelector('[data-testid="nav-settings"]')`,
    'ownership handoff',
  );
  results.push(await exercise(waiting.page, 'two-tab handoff'));
  await stopChrome();
  await startChrome();
  const restarted = await tab('/notes');
  results.push(await exercise(restarted.page, 'browser restart'));
  await evaluate(
    restarted.page,
    `window.__maintenanceFailure=window.__planoraMaintenanceProbe.run(
    async db=>db.getFirstAsync('SELECT count(*) AS n FROM tasks_items'),
    async()=>{ throw new Error('synthetic verification failure'); }
  ).then(()=>false,()=>true); 'started'`,
  );
  await until(
    restarted.page,
    `window.__planoraMaintenanceProbe?.getSnapshot().phase==='blocked'`,
    'failed maintenance blocked',
  );
  const failedHidden = await evaluate(
    restarted.page,
    `!document.querySelector('[data-testid="nav-settings"]') && document.body.innerText.includes('Data access is paused')`,
  );
  if (!failedHidden) throw new Error('Failed maintenance exposed normal routes');
  const beforeReload = await evaluate(restarted.page, 'performance.timeOrigin');
  await restarted.page.command('Page.reload');
  await until(
    restarted.page,
    `performance.timeOrigin!==${beforeReload}`,
    'fresh document after failure',
  );
  await until(
    restarted.page,
    `!!window.__planoraMaintenanceProbe && !!document.querySelector('[data-testid="nav-settings"]')`,
    'startup recovery after read-only failure',
  );
  results.push({ label: 'failure and reload', blocked: failedHidden, recovered: true });
  console.log(JSON.stringify({ status: 'PASS', results }));
} finally {
  await stopChrome();
  if (server?.exitCode === null) {
    server.kill();
    await Promise.race([new Promise((resolve) => server.once('exit', resolve)), pause(3000)]);
  }
  const actual = realpathSync(profile);
  const temporaryRoot = realpathSync(tmpdir());
  if (
    !actual.startsWith(temporaryRoot + sep) ||
    !actual.split(sep).at(-1)?.startsWith('planora-phase6c2c2d3-')
  )
    throw new Error('Refusing to remove an unexpected disposable profile');
  rmSync(actual, { recursive: true, force: true });
}
