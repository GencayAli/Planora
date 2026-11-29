// Disposable installed Web proof of the root-owned synthetic restore bridge.
// The probe is included only in a temporary build; normal source is restored
// before Chrome starts and the final production build must be run afterward.
import { spawn } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import WebSocket from 'ws';

const root = resolve(import.meta.dirname, '../..');
const gatePath = join(root, 'src/storage/LiveMaintenanceGate.tsx');
const profile = mkdtempSync(join(tmpdir(), 'planora-phase6c2c2d4-'));
const downloads = join(profile, 'downloads');
mkdirSync(downloads);
const webPort = 47541;
const cdpPort = 9397;
const base = `http://127.0.0.1:${webPort}`;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let server;
let chrome;
const sockets = [];

async function buildProbe() {
  const original = readFileSync(gatePath, 'utf8');
  const marker = '  return <>{content}</>;';
  if (original.split(marker).length !== 2)
    throw new Error('Root gate probe insertion point changed');
  const probe = original
    .replace(
      'const Context = createContext<LiveMaintenanceController | null>(null);',
      "import SyntheticRestoreProbe from '../../verification/phase6c2c1/SyntheticRestoreProbe';\n\nconst Context = createContext<LiveMaintenanceController | null>(null);",
    )
    .replace(
      marker,
      "  return <><SyntheticRestoreProbe maintenance={controller.maintenance} rootHosted controlsVisible={snapshot.phase === 'normal'} />{content}</>;",
    );
  try {
    writeFileSync(gatePath, probe);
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
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // Startup.
    }
    await pause(100);
  }
  throw new Error(`Unavailable ${url}`);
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
  await pause(150);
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
    const message = JSON.parse(raw);
    if (message.id && pending.has(message.id)) {
      const request = pending.get(message.id);
      clearTimeout(request.timer);
      pending.delete(message.id);
      request.resolve(message);
    }
  });
  socket.on('close', () => {
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(new Error('CDP socket closed'));
    }
    pending.clear();
  });
  return {
    command(method, params = {}) {
      return new Promise((resolve, reject) => {
        const next = ++id;
        const timer = setTimeout(() => reject(new Error(`CDP timeout: ${method}`)), 120_000);
        pending.set(next, { resolve, reject, timer });
        socket.send(JSON.stringify({ id: next, method, params }));
      });
    },
  };
}

async function tab(path = '/notes') {
  const target = await (
    await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: 'PUT' })
  ).json();
  const page = await connect(target.webSocketDebuggerUrl);
  await page.command('Runtime.enable');
  await page.command('Page.enable');
  await page.command('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  await page.command('Page.navigate', { url: `${base}${path}` });
  return { target, page };
}

async function evaluate(page, expression, userGesture = false) {
  const answer = await page.command('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture,
  });
  if (answer.error || answer.result?.exceptionDetails)
    throw new Error(JSON.stringify(answer.error ?? answer.result.exceptionDetails));
  return answer.result?.result?.value;
}

async function until(page, expression, label) {
  for (let i = 0; i < 150; i++) {
    if (await evaluate(page, expression)) return;
    await pause(100);
  }
  throw new Error(
    `Timed out ${label}: ${String(await evaluate(page, 'document.body.innerText')).slice(0, 500)}`,
  );
}

async function choose(page, selector, path) {
  const document = await page.command('DOM.getDocument');
  const found = await page.command('DOM.querySelector', {
    nodeId: document.result.root.nodeId,
    selector,
  });
  if (!found.result.nodeId) throw new Error(`Missing ${selector}`);
  await page.command('DOM.setFileInputFiles', { nodeId: found.result.nodeId, files: [path] });
}

async function downloaded() {
  for (let i = 0; i < 150; i++) {
    const name = readdirSync(downloads).find(
      (value) => value.startsWith('planora-before-restore') && value.endsWith('.json'),
    );
    if (name && statSync(join(downloads, name)).size > 0) return join(downloads, name);
    await pause(100);
  }
  throw new Error('No completed protection download');
}

async function prepare(page, label = 'Restored', design = 'digital-workspace') {
  for (const name of readdirSync(downloads)) {
    if (name.startsWith('planora-before-restore') && name.endsWith('.json'))
      rmSync(join(downloads, name));
  }
  await evaluate(page, 'window.__phase6c2c1.beginHandoff()');
  await evaluate(page, `document.querySelector('[data-testid="bridge-download"]').click()`, true);
  const protection = await downloaded();
  await choose(page, '[data-testid="bridge-protection-file"]', protection);
  const receipt = await evaluate(page, 'window.__phase6c2c1.verifyProtection()');
  const protectionSha = createHash('sha256').update(readFileSync(protection)).digest('hex');
  if (receipt.exportFileSha256 !== protectionSha) throw new Error('Protection readback mismatch');
  const targetBytes = await evaluate(
    page,
    `window.__phase6c2c1.createTargetFull(4,${JSON.stringify(label)},${JSON.stringify(design)}).then(bytes=>Array.from(bytes))`,
  );
  const targetPath = join(profile, 'target.json');
  writeFileSync(targetPath, Buffer.from(targetBytes));
  await choose(page, '[data-testid="bridge-target-file"]', targetPath);
  const pending = await evaluate(page, 'window.__phase6c2c1.prepareConfirmation()');
  if (pending.validity !== 'pending') throw new Error('Confirmation unavailable');
  await evaluate(page, 'window.__review=window.__phase6c2c1.reviewConfirmation(); true');
  await until(
    page,
    `!!document.querySelector('[data-testid="bridge-confirm"]')`,
    'confirmation review',
  );
  const disclosure = await evaluate(page, `document.querySelector('[role="dialog"]').innerText`);
  if (!disclosure.includes('replace all current Calendar, Notes, and Tasks data'))
    throw new Error('Replacement disclosure missing');
  await evaluate(page, `document.querySelector('[data-testid="bridge-confirm"]').click()`, true);
  await evaluate(page, 'window.__review');
  if ((await evaluate(page, 'window.__phase6c2c1.confirmationRecord().validity')) !== 'confirmed')
    throw new Error('Confirmation not accepted');
  return { protectionBytes: statSync(protection).size, targetBytes: targetBytes.length };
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
  let { page, target } = await tab();
  await until(
    page,
    `!!window.__phase6c2c1 && !!document.querySelector('[data-testid="bridge-download"]') && !!document.querySelector('[data-testid="nav-settings"]')`,
    'root-hosted probe',
  );
  await evaluate(page, 'window.__phase6c2c1.seedFull()');
  const sizes = await prepare(page);
  await evaluate(
    page,
    `window.__oldLease=window.__phase6c2c1.captureRootLease();
    window.__phase6c2c1Hold='afterPrepared'; window.__phase6c2c1AllowRelease=true;
    window.__execution=window.__phase6c2c1.executeBridge(); 'started'`,
  );
  await until(page, `window.__phase6c2c1Reached==='afterPrepared'`, 'PREPARED checkpoint');
  const phaseAtPrepared = await evaluate(page, 'window.__phase6c2c1.maintenanceState().phase');
  const hiddenAtPrepared = await evaluate(
    page,
    `!document.querySelector('[data-testid="nav-settings"]') && document.body.innerText.includes('maintenance is in progress')`,
  );
  if (phaseAtPrepared !== 'executing' || !hiddenAtPrepared)
    throw new Error('Normal route visible at PREPARED');
  await evaluate(
    page,
    `history.pushState({},'', '/calendar'); dispatchEvent(new PopStateEvent('popstate')); true`,
  );
  if (await evaluate(page, `!!document.querySelector('[data-testid="nav-settings"]')`))
    throw new Error('Navigation bypassed root maintenance');
  await evaluate(page, 'window.__phase6c2c1Release(); true');
  const restored = await evaluate(page, 'window.__execution');
  if (restored.phase !== 'FINALIZED') throw new Error('Restore did not finalize');
  await until(
    page,
    `window.__phase6c2c1.maintenanceState().phase==='normal' && !!document.querySelector('[data-testid="nav-settings"]')`,
    'fresh route generation',
  );
  const state = await evaluate(page, 'window.__phase6c2c1.state()');
  const oldRejected = await evaluate(
    page,
    `(() => { try { window.__oldLease.assertCurrent(); return false; } catch { return true; } })()`,
  );
  if (state.phase !== 'FINALIZED' || state.setting !== 'digital-workspace' || !oldRejected)
    throw new Error('Final state or lease mismatch');
  const expectedRows = await evaluate(page, 'window.__integratedTargetRows');
  if (JSON.stringify(state.rows) !== JSON.stringify(expectedRows))
    throw new Error('Full restored rowset differs from target');
  if (state.rows.notesPages.length !== 2 || state.rows.tasksItems.length !== 2)
    throw new Error('Expected hierarchy or tombstone missing');
  const generation = await evaluate(page, 'window.__phase6c2c1.maintenanceState().generation');
  const heapAfter = (await page.command('Runtime.getHeapUsage')).result?.usedSize;
  const userRoutes = ['/', '/calendar', '/notes', '/tasks', '/settings'];
  for (const path of userRoutes) {
    await page.command('Page.navigate', { url: `${base}${path}` });
    await until(
      page,
      `!!window.__phase6c2c1 && !!document.querySelector('[data-testid="nav-settings"]')`,
      `route ${path}`,
    );
    if (
      (await evaluate(page, 'window.__phase6c2c1.state().then(s=>s.setting)')) !==
      'digital-workspace'
    )
      throw new Error(`Restored setting lost on ${path}`);
  }
  const designs = [
    ['elegant-planner', 'Elegant Planner'],
    ['modern-minimal', 'Modern Minimal'],
    ['digital-workspace', 'Digital Workspace'],
  ];
  for (const [design, label] of designs) {
    const clicked = await evaluate(
      page,
      `(() => { const element = document.querySelector('[data-testid="design-${design}"]'); if (!element || !element.textContent?.includes(${JSON.stringify(label)})) return false; element.click(); return true; })()`,
    );
    if (!clicked) throw new Error(`Missing design control ${label}`);
    await until(
      page,
      `window.__phase6c2c1.state().then(s=>s.setting===${JSON.stringify(design)})`,
      `design ${design}`,
    );
  }
  await page.command('Network.enable');
  await page.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await page.command('Page.reload', { ignoreCache: true });
  await until(
    page,
    `!!window.__phase6c2c1 && !!document.querySelector('[data-testid="nav-settings"]')`,
    'offline reload',
  );
  const offlineState = await evaluate(page, 'window.__phase6c2c1.state()');
  if (
    offlineState.setting !== 'digital-workspace' ||
    JSON.stringify(offlineState.rows) !== JSON.stringify(expectedRows)
  )
    throw new Error('Offline reload lost restored pair');
  await page.command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  const originalPair = await evaluate(page, 'window.__phase6c2c1.state()');
  const secondSizes = await prepare(page, 'Second', 'modern-minimal');
  await evaluate(
    page,
    `window.__phase6c2c1Hold='afterPrepared'; window.__phase6c2c1AllowRelease=false;
    window.__execution=window.__phase6c2c1.executeBridge(); 'started'`,
  );
  await until(page, `window.__phase6c2c1Reached==='afterPrepared'`, 'second PREPARED checkpoint');
  await stopChrome();
  await startChrome();
  ({ page, target } = await tab('/notes'));
  await until(
    page,
    `!!window.__phase6c2c1 && !!document.querySelector('[data-testid="nav-settings"]')`,
    'restart recovery',
  );
  const recovered = await evaluate(page, 'window.__phase6c2c1.state()');
  if (
    recovered.phase !== 'ABORTED' ||
    recovered.setting !== originalPair.setting ||
    JSON.stringify(recovered.rows) !== JSON.stringify(originalPair.rows)
  )
    throw new Error('Process termination after PREPARED did not recover original pair');
  await page.command('Page.reload');
  await until(
    page,
    `!!window.__phase6c2c1 && !!document.querySelector('[data-testid="nav-settings"]')`,
    'idempotent recovery reload',
  );
  const recoveredAgain = await evaluate(page, 'window.__phase6c2c1.state()');
  if (
    recoveredAgain.phase !== 'ABORTED' ||
    JSON.stringify(recoveredAgain.rows) !== JSON.stringify(originalPair.rows)
  )
    throw new Error('Recovery was not idempotent');
  const thirdSizes = await prepare(page, 'Third', 'elegant-planner');
  const thirdExpectedRows = await evaluate(page, 'window.__integratedTargetRows');
  await evaluate(
    page,
    `window.__phase6c2c1Hold='afterCommitted'; window.__phase6c2c1AllowRelease=false;
    window.__execution=window.__phase6c2c1.executeBridge(); 'started'`,
  );
  await until(page, `window.__phase6c2c1Reached==='afterCommitted'`, 'COMMITTED checkpoint');
  await stopChrome();
  await startChrome();
  ({ page, target } = await tab('/settings'));
  await until(
    page,
    `!!window.__phase6c2c1 && !!document.querySelector('[data-testid="nav-settings"]')`,
    'post-COMMITTED restart',
  );
  const committedRecovery = await evaluate(page, 'window.__phase6c2c1.state()');
  if (
    committedRecovery.phase !== 'FINALIZED' ||
    committedRecovery.setting !== 'elegant-planner' ||
    JSON.stringify(committedRecovery.rows) !== JSON.stringify(thirdExpectedRows)
  )
    throw new Error('Process termination after COMMITTED did not finalize target pair');
  const waiting = await tab('/calendar');
  await fetch(`http://127.0.0.1:${cdpPort}/json/close/${target.id}`);
  await until(
    waiting.page,
    `!!window.__phase6c2c1 && !!document.querySelector('[data-testid="nav-settings"]')`,
    'two-tab ownership handoff',
  );
  const handoffState = await evaluate(waiting.page, 'window.__phase6c2c1.state()');
  if (
    handoffState.phase !== 'FINALIZED' ||
    handoffState.setting !== 'elegant-planner' ||
    JSON.stringify(handoffState.rows) !== JSON.stringify(thirdExpectedRows)
  )
    throw new Error('Two-tab handoff lost finalized pair');
  page = waiting.page;
  const result = {
    status: 'PASS',
    sizes,
    phaseAtPrepared,
    hiddenAtPrepared,
    finalPhase: state.phase,
    finalSetting: state.setting,
    generation,
    oldRejected,
    rowCounts: Object.fromEntries(
      Object.entries(state.rows).map(([name, rows]) => [name, rows.length]),
    ),
    heapAfter,
    routes: userRoutes,
    designs,
    offlineReload: 'PASS',
    processTerminationAfterPrepared: recovered.phase,
    recoveryReload: recoveredAgain.phase,
    secondSizes,
    processTerminationAfterCommitted: committedRecovery.phase,
    twoTabHandoff: handoffState.phase,
    thirdSizes,
  };
  console.log(JSON.stringify(result));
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
    !actual.split(sep).at(-1)?.startsWith('planora-phase6c2c2d4-')
  )
    throw new Error('Refusing to remove an unexpected disposable profile');
  rmSync(actual, { recursive: true, force: true });
}
