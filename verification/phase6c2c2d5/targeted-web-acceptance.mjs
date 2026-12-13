// Targeted disposable Web proof for size, memory, quota, and additional crashes.
// The probe is included only in a temporary build; normal source is restored
// before Chrome starts and the final production build must be run afterward.
import { execFile, spawn } from 'node:child_process';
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
import { promisify } from 'node:util';
import WebSocket from 'ws';

const root = resolve(import.meta.dirname, '../..');
const gatePath = join(root, 'src/storage/LiveMaintenanceGate.tsx');
const recoveryPath = join(root, 'src/storage/restore-recovery.ts');
const settingsPath = join(root, 'src/features/settings/infrastructure/sqlite-design-preference.ts');
const profile = mkdtempSync(join(tmpdir(), 'planora-phase6c2c2d5-'));
const targetFiles = mkdtempSync(join(tmpdir(), 'planora-phase6c2c2d5-files-'));
const downloads = join(profile, 'downloads');
mkdirSync(downloads);
const webPort = 47541;
const cdpPort = 9397;
const base = `http://127.0.0.1:${webPort}`;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const execFileAsync = promisify(execFile);
let server;
let chrome;
const sockets = [];
let browserConnection;
let activePageTargetId;

async function buildProbe() {
  const recoveryMode = process.argv.some((argument) => argument.startsWith('--recovery-'));
  const interruptSettings = process.argv.some((argument) =>
    argument.startsWith('--interrupt-setting-'),
  );
  const interruptRecoveryClose = process.argv.some((argument) =>
    argument.startsWith('--interrupt-recovery-close'),
  );
  const original = readFileSync(gatePath, 'utf8');
  const recoveryOriginal = readFileSync(recoveryPath, 'utf8');
  const settingsOriginal = readFileSync(settingsPath, 'utf8');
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
  const recoveryMarker = '      await closeRecovery(db, record, terminal, deps.now());';
  const recoveryProbe = recoveryOriginal.replace(
    recoveryMarker,
    `      if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('holdRecoveryClose')) {
        (window as unknown as { __phase6c2c2d5RecoveryReached?: string }).__phase6c2c2d5RecoveryReached = record.phase;
        await new Promise<void>(() => {});
      }
${recoveryMarker}`,
  );
  if (recoveryMode && recoveryProbe === recoveryOriginal)
    throw new Error('Startup recovery probe insertion point changed');
  const closeMarker =
    "    if (result.changes !== 1) throw new Error('Recovery close transition failed');";
  const closeProbe = recoveryOriginal.replace(
    closeMarker,
    `${closeMarker}
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('holdRecoveryTransaction')) {
      (window as unknown as { __phase6c2c2d6Reached?: string }).__phase6c2c2d6Reached = 'recoveryUpdateInsideTransaction';
      await new Promise<void>(() => {});
    }`,
  );
  if (interruptRecoveryClose && closeProbe === recoveryOriginal)
    throw new Error('Recovery transaction probe insertion point changed');
  const writeMarker = '  if (state.present) await Storage.setItem(DESIGN_KEY, state.value!);';
  const readMarker = 'export const readRawDesignPreference = () => Storage.getItem(DESIGN_KEY);';
  const settingsProbe = settingsOriginal
    .replace(
      readMarker,
      process.argv.includes('--interrupt-setting-read')
        ? `export const readRawDesignPreference = async () => {
  const pending = Storage.getItem(DESIGN_KEY);
  if (typeof window !== 'undefined' && (window as unknown as { __phase6c2c2d6Arm?: boolean }).__phase6c2c2d6Arm) {
    let settled = false;
    void pending.finally(() => { settled = true; }).catch(() => undefined);
    (window as unknown as { __phase6c2c2d6Reached?: string; __phase6c2c2d6Settled?: () => boolean }).__phase6c2c2d6Reached = 'settingsReadIssued';
    (window as unknown as { __phase6c2c2d6Settled?: () => boolean }).__phase6c2c2d6Settled = () => settled;
    await new Promise<void>(() => {});
  }
  return pending;
};`
        : readMarker,
    )
    .replace(
      writeMarker,
      process.argv.includes('--interrupt-setting-write')
        ? `  if (state.present) {
    const pending = Storage.setItem(DESIGN_KEY, state.value!);
    if (typeof window !== 'undefined' && (window as unknown as { __phase6c2c2d6Arm?: boolean }).__phase6c2c2d6Arm) {
      let settled = false;
      void pending.finally(() => { settled = true; }).catch(() => undefined);
      (window as unknown as { __phase6c2c2d6Reached?: string; __phase6c2c2d6Settled?: () => boolean }).__phase6c2c2d6Reached = 'settingsWriteIssued';
      (window as unknown as { __phase6c2c2d6Settled?: () => boolean }).__phase6c2c2d6Settled = () => settled;
      await new Promise<void>(() => {});
    }
    await pending;
  }`
        : writeMarker,
    );
  if (interruptSettings && settingsProbe === settingsOriginal)
    throw new Error('Settings I/O probe insertion point changed');
  try {
    writeFileSync(gatePath, probe);
    if (recoveryMode || interruptRecoveryClose)
      writeFileSync(recoveryPath, interruptRecoveryClose ? closeProbe : recoveryProbe);
    if (interruptSettings) writeFileSync(settingsPath, settingsProbe);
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
    if (recoveryMode || interruptRecoveryClose) writeFileSync(recoveryPath, recoveryOriginal);
    if (interruptSettings) writeFileSync(settingsPath, settingsOriginal);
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
      '--disable-extensions',
      '--no-first-run',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    {
      cwd: root,
      stdio: process.argv.includes('--inspect-tools') ? ['ignore', 'ignore', 'pipe'] : 'ignore',
      windowsHide: true,
    },
  );
  if (process.argv.includes('--inspect-tools')) {
    chrome.stderr?.on('data', (part) =>
      console.log(JSON.stringify({ chromeStderr: String(part).slice(0, 1000) })),
    );
    chrome.on('exit', (code, signal) =>
      console.log(JSON.stringify({ chromeExited: { code, signal } })),
    );
  }
  await untilFetch(`http://127.0.0.1:${cdpPort}/json/version`);
  const version = await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json();
  if (process.argv.includes('--inspect-tools'))
    console.log(
      JSON.stringify({ stage: 'chrome-started', pid: chrome.pid, version: version.Browser }),
    );
  browserConnection = await connect(version.webSocketDebuggerUrl);
}

async function stopChrome() {
  sockets.splice(0).forEach((socket) => socket.close());
  if (chrome?.exitCode === null) {
    const process = chrome;
    process.kill();
    await Promise.race([new Promise((resolve) => process.once('exit', resolve)), pause(3000)]);
  }
  chrome = undefined;
  browserConnection = undefined;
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
    command(method, params = {}, sessionId, timeoutMs = 120_000) {
      return new Promise((resolve, reject) => {
        const next = ++id;
        const timer = setTimeout(() => {
          pending.delete(next);
          reject(new Error(`CDP timeout: ${method}`));
        }, timeoutMs);
        pending.set(next, { resolve, reject, timer });
        socket.send(
          JSON.stringify({ id: next, method, params, ...(sessionId ? { sessionId } : {}) }),
        );
      });
    },
  };
}

async function tab(path = '/notes') {
  if (process.argv.includes('--inspect-tools'))
    console.log(JSON.stringify({ stage: 'creating-tab' }));
  const target = await (
    await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: 'PUT' })
  ).json();
  activePageTargetId = target.id;
  if (process.argv.includes('--inspect-tools'))
    console.log(
      JSON.stringify({ stage: 'tab-created', type: target.type, url: target.webSocketDebuggerUrl }),
    );
  const page = await connect(target.webSocketDebuggerUrl);
  if (process.argv.includes('--inspect-tools'))
    console.log(JSON.stringify({ stage: 'tab-connected' }));
  await page.command('Runtime.enable');
  if (process.argv.includes('--inspect-tools'))
    console.log(JSON.stringify({ stage: 'runtime-enabled' }));
  await page.command('Page.enable');
  if (process.argv.includes('--inspect-tools'))
    console.log(JSON.stringify({ stage: 'page-enabled' }));
  await page.command('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  if (process.argv.includes('--inspect-tools'))
    console.log(JSON.stringify({ stage: 'downloads-enabled' }));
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
    const entries = readdirSync(downloads);
    const name = entries.find(
      (value) => value.startsWith('planora-before-restore') && value.endsWith('.json'),
    );
    if (
      name &&
      !entries.some((value) => value.endsWith('.crdownload')) &&
      statSync(join(downloads, name)).size > 0
    ) {
      try {
        JSON.parse(readFileSync(join(downloads, name), 'utf8'));
        return join(downloads, name);
      } catch {
        // Wait for the browser to finish the downloaded JSON file.
      }
    }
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
  const targetPath = join(targetFiles, 'target.json');
  writeFileSync(targetPath, Buffer.from(targetBytes));
  await choose(page, '[data-testid="bridge-target-file"]', targetPath);
  await pause(150);
  let pending;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      pending = await evaluate(page, 'window.__phase6c2c1.prepareConfirmation()');
      break;
    } catch (error) {
      if (!String(error).includes('NotReadableError') || attempt === 2) throw error;
      await choose(page, '[data-testid="bridge-protection-file"]', protection);
      await choose(page, '[data-testid="bridge-target-file"]', targetPath);
      await pause(250);
    }
  }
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

function buildSizedTarget(protectionPath, goal, label) {
  const source = JSON.parse(readFileSync(protectionPath, 'utf8'));
  const { digest: ignoredDigest, ...payload } = source;
  payload.settings.designPreference = { present: true, value: 'digital-workspace' };
  const sized = payload.datasets.tasksItems.find((item) => item.id === 'sized-task-0');
  if (!sized) throw new Error('Sized task absent');
  sized.title = `${label} task`;
  const encode = () => {
    const hex = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    return Buffer.from(JSON.stringify({ ...payload, digest: { algorithm: 'SHA-256', hex } }));
  };
  const delta = goal - encode().length;
  const length = sized.description.length + delta;
  if (length < 0 || length > 1_048_576) throw new Error('Target size adjustment invalid');
  sized.description = 'x'.repeat(length);
  const bytes = encode();
  if (bytes.length !== goal) throw new Error(`Target measured ${bytes.length}`);
  return {
    bytes,
    rowsSha256: createHash('sha256').update(JSON.stringify(payload.datasets)).digest('hex'),
  };
}

function buildExpandingTarget(protectionPath) {
  const source = JSON.parse(readFileSync(protectionPath, 'utf8'));
  const { digest: ignoredDigest, ...payload } = source;
  payload.settings.designPreference = { present: true, value: 'digital-workspace' };
  const template = payload.datasets.tasksItems[0];
  payload.datasets.tasksItems.push(
    ...Array.from({ length: 9 }, (_, index) => ({
      ...template,
      id: `quota-task-${index}`,
      title: `Quota task ${index}`,
      description: 'x'.repeat(900_000),
      sortOrder: String(100 + index),
    })),
  );
  payload.datasets.tasksItems.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  payload.counts.tasksItems = payload.datasets.tasksItems.length;
  const hex = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  const bytes = Buffer.from(JSON.stringify({ ...payload, digest: { algorithm: 'SHA-256', hex } }));
  if (bytes.length >= 10_485_760) throw new Error('Quota target over size limit');
  return {
    bytes,
    rowsSha256: createHash('sha256').update(JSON.stringify(payload.datasets)).digest('hex'),
  };
}

async function measure(page, task) {
  const samples = [];
  const processSamples = [];
  const processMode = process.argv.includes('--memory-process');
  const samplerErrors = [];
  let busy = false;
  let processBusy = false;
  const sample = async () => {
    if (busy) return;
    busy = true;
    try {
      const response = await page.command('Runtime.getHeapUsage');
      if (Number.isFinite(response.result?.usedSize)) samples.push(response.result.usedSize);
    } finally {
      busy = false;
    }
  };
  const sampleProcess = async () => {
    if (!processMode || processBusy) return;
    processBusy = true;
    try {
      const observedAtMs = performance.now();
      const info = (await browserConnection.command('SystemInfo.getProcessInfo')).result
        ?.processInfo;
      const pids = info?.map((entry) => entry.id).filter(Number.isSafeInteger) ?? [];
      if (!pids.length) return;
      const script = `$ids = @(${pids.join(',')}); Get-Process -Id $ids -ErrorAction SilentlyContinue | Select-Object Id,PrivateMemorySize64,WorkingSet64,PeakWorkingSet64 | ConvertTo-Json -Compress`;
      let stdout;
      try {
        ({ stdout } = await execFileAsync(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', script],
          { windowsHide: true, timeout: 15_000 },
        ));
      } catch (error) {
        if (!error.stdout) throw error;
        stdout = error.stdout;
      }
      const counters = stdout.trim() ? JSON.parse(stdout) : [];
      const byId = new Map(
        (Array.isArray(counters) ? counters : [counters]).map((row) => [row.Id, row]),
      );
      const processes = info.flatMap((entry) => {
        const row = byId.get(entry.id);
        return row
          ? [
              {
                type: entry.type,
                pid: entry.id,
                privateBytes: row.PrivateMemorySize64,
                workingSetBytes: row.WorkingSet64,
                peakWorkingSetBytes: row.PeakWorkingSet64,
              },
            ]
          : [];
      });
      processSamples.push({
        observedAtMs,
        processes,
        privateBytesTotal: processes.reduce((sum, entry) => sum + entry.privateBytes, 0),
        privateBytesRenderer: processes
          .filter((entry) => entry.type === 'renderer')
          .reduce((sum, entry) => sum + entry.privateBytes, 0),
        privateBytesBrowser:
          processes.find((entry) => entry.type === 'browser')?.privateBytes ?? null,
        workingSetBytesSummed: processes.reduce((sum, entry) => sum + entry.workingSetBytes, 0),
      });
    } finally {
      processBusy = false;
    }
  };
  await sample();
  if (processMode) await sampleProcess();
  const started = performance.now();
  const interval = setInterval(
    () => void sample().catch((error) => samplerErrors.push(String(error))),
    100,
  );
  const processInterval = processMode
    ? setInterval(
        () => void sampleProcess().catch((error) => samplerErrors.push(String(error))),
        500,
      )
    : null;
  try {
    const value = await task();
    const durationMs = Math.round(performance.now() - started);
    await sample();
    if (processMode) await sampleProcess();
    if (processMode) {
      await pause(1000);
      await sampleProcess();
    }
    const processFirst = processSamples[0];
    const processLast = processSamples.at(-1);
    const processIds = new Map(
      processSamples.flatMap((entry) =>
        entry.processes.map((process) => [process.pid, process.type]),
      ),
    );
    return {
      value,
      durationMs,
      sampleIntervalMs: 100,
      samples: samples.length,
      usedHeapBefore: samples[0],
      usedHeapAfter: samples.at(-1),
      sampledUsedHeapMax: Math.max(...samples),
      samplerErrors,
      ...(processMode
        ? {
            processSampleTargetIntervalMs: 500,
            processSampleCount: processSamples.length,
            processObservedIntervalsMs: processSamples
              .slice(1)
              .map((entry, index) =>
                Math.round(entry.observedAtMs - processSamples[index].observedAtMs),
              ),
            processIds: [...processIds].map(([pid, type]) => ({ pid, type })),
            privateBytesTotalBefore: processFirst?.privateBytesTotal,
            privateBytesTotalAfterIdle: processLast?.privateBytesTotal,
            sampledPrivateBytesTotalMax: Math.max(
              ...processSamples.map((entry) => entry.privateBytesTotal),
            ),
            sampledPrivateBytesRendererMax: Math.max(
              ...processSamples.map((entry) => entry.privateBytesRenderer),
            ),
            sampledPrivateBytesBrowserMax: Math.max(
              ...processSamples.map((entry) => entry.privateBytesBrowser ?? 0),
            ),
            sampledWorkingSetBytesSummedMax: Math.max(
              ...processSamples.map((entry) => entry.workingSetBytesSummed),
            ),
          }
        : {}),
    };
  } finally {
    clearInterval(interval);
    if (processInterval) clearInterval(processInterval);
  }
}

async function sizedRestore(page, goal, label, checkOverLimit = false) {
  return measure(page, async () => {
    const current = await evaluate(page, `window.__phase6c2c1.setCurrentBackupSize(${goal})`);
    if (current !== goal) throw new Error('Current backup size mismatch');
    for (const name of readdirSync(downloads)) {
      if (name.startsWith('planora-before-restore') && name.endsWith('.json'))
        rmSync(join(downloads, name));
    }
    await evaluate(page, 'window.__phase6c2c1.beginHandoff()');
    await evaluate(page, `document.querySelector('[data-testid="bridge-download"]').click()`, true);
    const protection = await downloaded();
    if (statSync(protection).size !== goal) throw new Error('Protection file size mismatch');
    if (checkOverLimit) {
      const over = join(targetFiles, 'over-limit.json');
      writeFileSync(over, Buffer.concat([readFileSync(protection), Buffer.from(' ')]));
      await choose(page, '[data-testid="bridge-protection-file"]', over);
      const rejected = await evaluate(
        page,
        `window.__phase6c2c1.verifyProtection().then(()=>false,e=>String(e).includes('size limit'))`,
      );
      if (!rejected) throw new Error('10 MiB plus one protection file was not rejected');
    }
    await choose(page, '[data-testid="bridge-protection-file"]', protection);
    let receipt;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        receipt = await evaluate(page, 'window.__phase6c2c1.verifyProtection()');
        break;
      } catch (error) {
        if (!String(error).includes('NotReadableError') || attempt === 2) throw error;
        await choose(page, '[data-testid="bridge-protection-file"]', protection);
        await pause(250);
      }
    }
    const sha = createHash('sha256').update(readFileSync(protection)).digest('hex');
    if (receipt.exportFileSha256 !== sha) throw new Error('Protection SHA receipt mismatch');
    const target = buildSizedTarget(protection, goal, label);
    const targetPath = join(targetFiles, 'target-sized.json');
    writeFileSync(targetPath, target.bytes);
    if (checkOverLimit) {
      const over = join(targetFiles, 'over-limit.json');
      await choose(page, '[data-testid="bridge-target-file"]', over);
      const rejected = await evaluate(
        page,
        `window.__phase6c2c1.prepareConfirmation().then(()=>false,e=>String(e).includes('size limit'))`,
      );
      if (!rejected) throw new Error('10 MiB plus one target file was not rejected');
    }
    await choose(page, '[data-testid="bridge-target-file"]', targetPath);
    const pending = await evaluate(page, 'window.__phase6c2c1.prepareConfirmation()');
    if (pending.validity !== 'pending') throw new Error('Sized confirmation unavailable');
    await evaluate(page, 'window.__review=window.__phase6c2c1.reviewConfirmation(); true');
    await until(
      page,
      `!!document.querySelector('[data-testid="bridge-confirm"]')`,
      'sized confirmation',
    );
    await evaluate(page, `document.querySelector('[data-testid="bridge-confirm"]').click()`, true);
    await evaluate(page, 'window.__review');
    const completed = await evaluate(page, 'window.__phase6c2c1.executeBridge()');
    if (completed.phase !== 'FINALIZED') throw new Error('Sized restore did not finalize');
    await until(
      page,
      `window.__phase6c2c1.maintenanceState().phase==='normal'`,
      'sized fresh generation',
    );
    const state = await evaluate(
      page,
      `window.__phase6c2c1.state().then(s=>({ phase:s.phase, setting:s.setting, rowsSha256:s.rowsSha256, taskCount:s.rows.tasksItems.length }))`,
    );
    if (
      state.phase !== 'FINALIZED' ||
      state.setting !== 'digital-workspace' ||
      state.rowsSha256 !== target.rowsSha256 ||
      state.taskCount !== 12
    )
      throw new Error(`Sized restored pair mismatch: ${JSON.stringify(state)}`);
    return {
      protectionBytes: goal,
      targetBytes: target.bytes.length,
      state,
      overLimitRejected: checkOverLimit,
    };
  });
}

async function crashSeries(firstPage) {
  let page = firstPage;
  const cases = [
    ['beforePrepared', null, 'original'],
    ['afterSettings', 'ABORTED', 'original'],
    ['duringReplacement', 'ABORTED', 'original'],
    ['beforeReceipt', 'ABORTED', 'original'],
    ['afterReceiptBeforeCommit', 'ABORTED', 'original'],
    ['duringFinalization', 'FINALIZED', 'target'],
    ['afterFinalized', 'FINALIZED', 'target'],
  ];
  const outcomes = [];
  for (const [index, [checkpoint, phase, pair]] of cases.entries()) {
    const before = await evaluate(page, 'window.__phase6c2c1.state()');
    const previousPhase = before.phase;
    await prepare(page, `Crash${index}`, 'digital-workspace');
    const targetRows = await evaluate(page, 'window.__integratedTargetRows');
    await evaluate(
      page,
      `window.__phase6c2c1Hold=${JSON.stringify(checkpoint)};
       window.__phase6c2c1AllowRelease=false;
       window.__phase6c2c1Reached=undefined;
       window.__execution=window.__phase6c2c1.executeBridge(); 'started'`,
    );
    await until(page, `window.__phase6c2c1Reached===${JSON.stringify(checkpoint)}`, checkpoint);
    const hidden = await evaluate(
      page,
      `window.__phase6c2c1.maintenanceState().phase==='executing' && !document.querySelector('[data-testid="nav-settings"]')`,
    );
    if (!hidden) throw new Error(`Normal route visible at ${checkpoint}`);
    const killedPid = chrome.pid;
    await stopChrome();
    await startChrome();
    ({ page } = await tab('/notes'));
    await until(
      page,
      `!!window.__phase6c2c1 && !!document.querySelector('[data-testid="nav-settings"]')`,
      `startup after ${checkpoint}`,
    );
    const recovered = await evaluate(page, 'window.__phase6c2c1.state()');
    const expectedRows = pair === 'target' ? targetRows : before.rows;
    const expectedSetting = pair === 'target' ? 'digital-workspace' : before.setting;
    const expectedPhase = phase ?? previousPhase;
    if (
      recovered.phase !== expectedPhase ||
      recovered.setting !== expectedSetting ||
      JSON.stringify(recovered.rows) !== JSON.stringify(expectedRows)
    )
      throw new Error(`Restart pair mismatch at ${checkpoint}`);
    await page.command('Page.reload');
    await until(
      page,
      `!!window.__phase6c2c1 && !!document.querySelector('[data-testid="nav-settings"]')`,
      `idempotence after ${checkpoint}`,
    );
    const repeated = await evaluate(page, 'window.__phase6c2c1.state()');
    if (
      repeated.phase !== expectedPhase ||
      repeated.setting !== expectedSetting ||
      JSON.stringify(repeated.rows) !== JSON.stringify(expectedRows)
    )
      throw new Error(`Idempotence mismatch at ${checkpoint}`);
    outcomes.push({
      checkpoint,
      killedPid,
      phase: recovered.phase,
      pair,
      hidden,
      idempotent: true,
    });
  }
  return outcomes;
}

async function recoveryCrashSeries(firstPage) {
  let page = firstPage;
  const outcomes = [];
  const checkpoints = process.argv.includes('--recovery-committed')
    ? ['afterCommitted']
    : process.argv.includes('--recovery-prepared')
      ? ['afterPrepared']
      : ['afterPrepared', 'afterCommitted'];
  for (const [index, checkpoint] of checkpoints.entries()) {
    const before = await evaluate(page, 'window.__phase6c2c1.state()');
    await prepare(page, `Recover${index}`, 'digital-workspace');
    const targetRows = await evaluate(page, 'window.__integratedTargetRows');
    await evaluate(
      page,
      `window.__phase6c2c1Hold=${JSON.stringify(checkpoint)};
       window.__phase6c2c1AllowRelease=false;
       window.__phase6c2c1Reached=undefined;
       window.__execution=window.__phase6c2c1.executeBridge(); 'started'`,
    );
    await until(page, `window.__phase6c2c1Reached===${JSON.stringify(checkpoint)}`, checkpoint);
    await stopChrome();
    await startChrome();
    ({ page } = await tab('/notes?holdRecoveryClose=1'));
    await until(
      page,
      `!!window.__phase6c2c2d5RecoveryReached`,
      `startup recovery close hold after ${checkpoint}`,
    );
    const recoveryReached = await evaluate(page, 'window.__phase6c2c2d5RecoveryReached');
    const blocked = await evaluate(
      page,
      `!document.querySelector('[data-testid="nav-settings"]') && document.body.innerText.includes('Checking Planora storage')`,
    );
    if (!blocked || recoveryReached !== (checkpoint === 'afterPrepared' ? 'PREPARED' : 'COMMITTED'))
      throw new Error(`Startup visibility or phase mismatch after ${checkpoint}`);
    const secondKilledPid = chrome.pid;
    await stopChrome();
    await startChrome();
    ({ page } = await tab('/notes'));
    await until(
      page,
      `!!window.__phase6c2c1 && !!document.querySelector('[data-testid="nav-settings"]')`,
      `second startup after ${checkpoint}`,
    );
    const recovered = await evaluate(page, 'window.__phase6c2c1.state()');
    const expectedRows = checkpoint === 'afterPrepared' ? before.rows : targetRows;
    const expectedSetting = checkpoint === 'afterPrepared' ? before.setting : 'digital-workspace';
    const expectedPhase = checkpoint === 'afterPrepared' ? 'ABORTED' : 'FINALIZED';
    if (
      recovered.phase !== expectedPhase ||
      recovered.setting !== expectedSetting ||
      JSON.stringify(recovered.rows) !== JSON.stringify(expectedRows)
    )
      throw new Error(`Second startup pair mismatch after ${checkpoint}`);
    outcomes.push({
      checkpoint,
      recoveryReached,
      blocked,
      secondKilledPid,
      phase: recovered.phase,
    });
  }
  return outcomes;
}

async function settingsInterruptSeries(firstPage, kind) {
  const before = await evaluate(firstPage, 'window.__phase6c2c1.state()');
  await prepare(firstPage, `Settings${kind}`);
  await evaluate(
    firstPage,
    `window.__phase6c2c1Hold='afterPrepared';
    window.__phase6c2c1AllowRelease=true;
    window.__phase6c2c1Reached=undefined;
    window.__execution=window.__phase6c2c1.executeBridge(); 'started'`,
  );
  await until(firstPage, `window.__phase6c2c1Reached==='afterPrepared'`, 'before Settings I/O');
  await evaluate(firstPage, `window.__phase6c2c2d6Arm=true; window.__phase6c2c1Release(); true`);
  const marker = kind === 'Write' ? 'settingsWriteIssued' : 'settingsReadIssued';
  await until(firstPage, `window.__phase6c2c2d6Reached===${JSON.stringify(marker)}`, marker);
  const settledAtKill = await evaluate(firstPage, `window.__phase6c2c2d6Settled()`);
  const blocked = await evaluate(
    firstPage,
    `!document.querySelector('[data-testid="nav-settings"]') && window.__phase6c2c1.maintenanceState().phase==='executing'`,
  );
  if (!blocked) throw new Error('Normal route visible during Settings I/O hold');
  const killedPid = chrome.pid;
  await stopChrome();
  await startChrome();
  const { page } = await tab('/notes');
  await until(
    page,
    `!!window.__phase6c2c1 && !!document.querySelector('[data-testid="nav-settings"]')`,
    'Settings interruption recovery',
  );
  const recovered = await evaluate(page, 'window.__phase6c2c1.state()');
  if (
    recovered.phase !== 'ABORTED' ||
    recovered.setting !== before.setting ||
    JSON.stringify(recovered.rows) !== JSON.stringify(before.rows)
  )
    throw new Error(`Settings interruption pair mismatch: ${JSON.stringify(recovered)}`);
  await page.command('Page.reload');
  await until(
    page,
    `!!window.__phase6c2c1 && !!document.querySelector('[data-testid="nav-settings"]')`,
    'Settings interruption idempotence',
  );
  const repeated = await evaluate(page, 'window.__phase6c2c1.state()');
  if (
    repeated.phase !== 'ABORTED' ||
    repeated.setting !== before.setting ||
    JSON.stringify(repeated.rows) !== JSON.stringify(before.rows)
  )
    throw new Error('Settings interruption idempotence mismatch');
  return {
    kind,
    marker,
    settledAtKill,
    blocked,
    killedPid,
    recoveredPhase: recovered.phase,
    originalRows: true,
    originalSetting: true,
    idempotent: true,
  };
}

async function recoveryCloseInterruptSeries(firstPage, committed) {
  const checkpoint = committed ? 'afterCommitted' : 'afterPrepared';
  await until(
    firstPage,
    `!!window.__phase6c2c1 && !!document.querySelector('[data-testid="nav-settings"]')`,
    'recovery close starting state',
  );
  const before = await evaluate(firstPage, 'window.__phase6c2c1.state()');
  await prepare(firstPage, `RecoveryClose${checkpoint}`);
  const targetRows = await evaluate(firstPage, 'window.__integratedTargetRows');
  await evaluate(
    firstPage,
    `window.__phase6c2c1Hold=${JSON.stringify(checkpoint)};
    window.__phase6c2c1AllowRelease=false;
    window.__phase6c2c1Reached=undefined;
    window.__execution=window.__phase6c2c1.executeBridge(); 'started'`,
  );
  await until(firstPage, `window.__phase6c2c1Reached===${JSON.stringify(checkpoint)}`, checkpoint);
  await stopChrome();
  await startChrome();
  const { page: recoveringPage } = await tab('/notes?holdRecoveryTransaction=1');
  await until(
    recoveringPage,
    `window.__phase6c2c2d6Reached==='recoveryUpdateInsideTransaction'`,
    'recovery close transaction',
  );
  const blocked = await evaluate(
    recoveringPage,
    `!document.querySelector('[data-testid="nav-settings"]') && document.body.innerText.includes('Checking Planora storage')`,
  );
  if (!blocked) throw new Error('Normal route visible inside recovery finalization transaction');
  const killedPid = chrome.pid;
  await stopChrome();
  await startChrome();
  const { page } = await tab('/notes');
  await until(
    page,
    `!!window.__phase6c2c1 && !!document.querySelector('[data-testid="nav-settings"]')`,
    'recovery transaction restart',
  );
  const recovered = await evaluate(page, 'window.__phase6c2c1.state()');
  const expectedRows = committed ? targetRows : before.rows;
  const expectedSetting = committed ? 'digital-workspace' : before.setting;
  const expectedPhase = committed ? 'FINALIZED' : 'ABORTED';
  if (
    recovered.phase !== expectedPhase ||
    recovered.setting !== expectedSetting ||
    JSON.stringify(recovered.rows) !== JSON.stringify(expectedRows)
  )
    throw new Error('Recovery transaction interruption pair mismatch');
  await page.command('Page.reload');
  await until(
    page,
    `!!window.__phase6c2c1 && !!document.querySelector('[data-testid="nav-settings"]')`,
    'recovery transaction idempotence',
  );
  const repeated = await evaluate(page, 'window.__phase6c2c1.state()');
  if (
    repeated.phase !== expectedPhase ||
    repeated.setting !== expectedSetting ||
    JSON.stringify(repeated.rows) !== JSON.stringify(expectedRows)
  )
    throw new Error('Recovery transaction idempotence mismatch');
  return {
    checkpoint,
    held: 'after close UPDATE, before transaction commit',
    blocked,
    killedPid,
    recoveredPhase: recovered.phase,
    pair: committed ? 'target' : 'original',
    idempotent: true,
  };
}

async function quotaAttempt(page, checkpoint = 'beforePrepared') {
  const before = await evaluate(page, 'window.__phase6c2c1.state()');
  await evaluate(page, 'window.__phase6c2c1.beginHandoff()');
  await evaluate(page, `document.querySelector('[data-testid="bridge-download"]').click()`, true);
  const protection = await downloaded();
  await choose(page, '[data-testid="bridge-protection-file"]', protection);
  await evaluate(page, 'window.__phase6c2c1.verifyProtection()');
  const target = buildExpandingTarget(protection);
  const targetPath = join(targetFiles, 'quota-target.json');
  writeFileSync(targetPath, target.bytes);
  await choose(page, '[data-testid="bridge-target-file"]', targetPath);
  await pause(150);
  console.log(JSON.stringify({ quotaTargetBytes: statSync(targetPath).size }));
  await evaluate(page, 'window.__phase6c2c1.prepareConfirmation()');
  await evaluate(page, 'window.__review=window.__phase6c2c1.reviewConfirmation(); true');
  await until(
    page,
    `!!document.querySelector('[data-testid="bridge-confirm"]')`,
    'quota confirmation',
  );
  await evaluate(page, `document.querySelector('[data-testid="bridge-confirm"]').click()`, true);
  await evaluate(page, 'window.__review');
  await evaluate(
    page,
    `window.__phase6c2c1Hold=${JSON.stringify(checkpoint)};
     window.__phase6c2c1AllowRelease=true;
     window.__execution=window.__phase6c2c1.executeBridge().then(
       value=>({ok:true,phase:value.phase}), error=>({ok:false,error:String(error)})); 'started'`,
  );
  await until(
    page,
    `window.__phase6c2c1Reached===${JSON.stringify(checkpoint)}`,
    `quota ${checkpoint}`,
  );
  const quotaBefore = await page.command('Storage.getUsageAndQuota', { origin: base });
  const override = await page.command('Storage.overrideQuotaForOrigin', {
    origin: base,
    quotaSize: 0,
  });
  const quotaConstrained = await page.command('Storage.getUsageAndQuota', { origin: base });
  console.log(
    JSON.stringify({ quotaBefore: quotaBefore.result, quotaConstrained: quotaConstrained.result }),
  );
  await evaluate(page, 'window.__phase6c2c1Release(); true');
  const execution = await evaluate(page, 'window.__execution');
  const lastCheckpoint = await evaluate(page, 'window.__phase6c2c1LastPoint ?? null');
  const phase = await evaluate(page, 'window.__phase6c2c1?.maintenanceState()?.phase ?? null');
  const visible = await evaluate(page, `!!document.querySelector('[data-testid="nav-settings"]')`);
  const documentInfo = await evaluate(
    page,
    `({path:location.pathname,text:document.body.innerText.slice(0,500)})`,
  );
  console.log(JSON.stringify({ execution, lastCheckpoint, phase, visible, documentInfo }));
  await page.command('Storage.overrideQuotaForOrigin', { origin: base });
  await page.command('Page.reload');
  await pause(300);
  await until(
    page,
    `!!window.__phase6c2c1 && !!document.querySelector('[data-testid="nav-settings"]')`,
    'quota recovery after override removed',
  );
  const recovered = await evaluate(page, 'window.__phase6c2c1.state()');
  let retry = null;
  if (!execution.ok && JSON.stringify(recovered.rows) === JSON.stringify(before.rows)) {
    try {
      await prepare(page, 'Retry', 'digital-workspace');
      retry = await evaluate(page, 'window.__phase6c2c1.executeBridge()');
      if (retry.phase !== 'FINALIZED') throw new Error('Quota retry did not finalize');
    } catch (error) {
      retry = { error: String(error) };
    }
  }
  return {
    checkpoint,
    targetBytes: target.bytes.length,
    quotaBefore: quotaBefore.result,
    override: override.result,
    quotaConstrained: quotaConstrained.result,
    execution,
    lastCheckpoint,
    phase,
    visible,
    documentInfo,
    recovered: {
      phase: recovered.phase,
      setting: recovered.setting,
      unchangedRows: JSON.stringify(recovered.rows) === JSON.stringify(before.rows),
      targetDigestMatches: recovered.rowsSha256 === target.rowsSha256,
    },
    retry,
  };
}

try {
  if (process.argv.includes('--inspect-tools')) console.log(JSON.stringify({ stage: 'building' }));
  await buildProbe();
  if (process.argv.includes('--inspect-tools')) console.log(JSON.stringify({ stage: 'built' }));
  server = spawn(process.execPath, ['verification/calendar/serve-expo-dist.mjs'], {
    cwd: root,
    env: { ...process.env, PLANORA_WEB_PORT: String(webPort) },
    stdio: 'ignore',
    windowsHide: true,
  });
  await untilFetch(base);
  await startChrome();
  if (process.argv.includes('--inspect-tools'))
    console.log(JSON.stringify({ stage: 'chrome-ready' }));
  const { page } = await tab('/notes');
  if (process.argv.includes('--inspect-tools')) console.log(JSON.stringify({ stage: 'tab-open' }));
  await until(
    page,
    `!!window.__phase6c2c1 && !!document.querySelector('[data-testid="nav-settings"]')`,
    'targeted root probe',
  );
  await evaluate(page, 'window.__phase6c2c1.seedFull()');
  if (process.argv.includes('--inspect-tools')) console.log(JSON.stringify({ stage: 'seeded' }));
  if (process.argv.includes('--inspect-tools')) {
    const worker = (await browserConnection.command('Target.getTargets')).result.targetInfos.find(
      (target) => target.type === 'worker' && target.parentId === activePageTargetId,
    );
    const remoteTargets = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
    const workerDirect = remoteTargets.find((target) => target.id === worker?.targetId);
    const workerProtocol = {};
    if (workerDirect) {
      const workerPage = await connect(workerDirect.webSocketDebuggerUrl);
      for (const method of [
        'Runtime.enable',
        'Runtime.runIfWaitingForDebugger',
        'Runtime.getHeapUsage',
      ]) {
        try {
          workerProtocol[method] = await workerPage.command(method, {}, undefined, 5_000);
        } catch (error) {
          workerProtocol[method] = String(error);
        }
      }
    }
    console.log(
      JSON.stringify({
        processInfo: await browserConnection.command('SystemInfo.getProcessInfo'),
        worker,
        workerProtocol,
        browserVersion: await browserConnection.command('Browser.getVersion'),
      }),
    );
  } else if (
    process.argv.includes('--interrupt-setting-write') ||
    process.argv.includes('--interrupt-setting-read')
  ) {
    const kind = process.argv.includes('--interrupt-setting-write') ? 'Write' : 'Read';
    console.log(
      JSON.stringify({
        status: 'OBSERVED',
        interruption: await settingsInterruptSeries(page, kind),
      }),
    );
  } else if (process.argv.some((argument) => argument.startsWith('--interrupt-recovery-close'))) {
    console.log(
      JSON.stringify({
        status: 'PASS',
        interruption: await recoveryCloseInterruptSeries(
          page,
          process.argv.includes('--interrupt-recovery-close-committed'),
        ),
      }),
    );
  } else if (
    process.argv.includes('--recovery-crash') ||
    process.argv.includes('--recovery-prepared') ||
    process.argv.includes('--recovery-committed')
  ) {
    console.log(
      JSON.stringify({ status: 'PASS', recoveryCrashes: await recoveryCrashSeries(page) }),
    );
  } else if (process.argv.includes('--crash')) {
    console.log(JSON.stringify({ status: 'PASS', crashes: await crashSeries(page) }));
  } else if (process.argv.some((argument) => argument.startsWith('--quota'))) {
    const argument = process.argv.find((value) => value.startsWith('--quota='));
    const checkpoint = argument?.slice('--quota='.length) || 'beforePrepared';
    console.log(
      JSON.stringify({ status: 'OBSERVED', quota: await quotaAttempt(page, checkpoint) }),
    );
  } else if (process.argv.some((argument) => argument.startsWith('--memory-single='))) {
    const goal = Number(
      process.argv.find((argument) => argument.startsWith('--memory-single='))?.split('=')[1],
    );
    if (![5_242_880, 9_437_184, 10_485_760].includes(goal))
      throw new Error('Unsupported memory size');
    console.log(
      JSON.stringify({
        status: 'PASS',
        run: await sizedRestore(page, goal, 'Single', goal === 10_485_760),
      }),
    );
  } else {
    const runs = [];
    runs.push(await sizedRestore(page, 5_242_880, 'First'));
    runs.push(await sizedRestore(page, 9_437_184, 'Again'));
    runs.push(await sizedRestore(page, 9_437_184, 'Third'));
    runs.push(await sizedRestore(page, 10_485_760, 'Exact', true));
    console.log(JSON.stringify({ status: 'PASS', runs }));
  }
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
    !actual.split(sep).at(-1)?.startsWith('planora-phase6c2c2d5-')
  )
    throw new Error('Refusing to remove an unexpected disposable profile');
  rmSync(actual, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
  const actualFiles = realpathSync(targetFiles);
  if (
    !actualFiles.startsWith(temporaryRoot + sep) ||
    !actualFiles.split(sep).at(-1)?.startsWith('planora-phase6c2c2d5-files-')
  )
    throw new Error('Refusing to remove unexpected target files');
  rmSync(actualFiles, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
}
