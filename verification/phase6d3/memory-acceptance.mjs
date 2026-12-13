// Isolated synthetic evidence. The V8 cap is real; whole-device RAM remains unconstrained.
import { spawn, execFile } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import {
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir, totalmem, freemem, release } from 'node:os';
import { join, sep } from 'node:path';
import WebSocket from 'ws';

const execFileAsync = promisify(execFile);
const root = realpathSync('.');
const profile = mkdtempSync(join(tmpdir(), 'planora-phase6d3-memory-'));
const downloads = join(profile, 'downloads');
mkdirSync(downloads);
const webPort = 47673;
const cdpPort = 9473;
const base = 'http://127.0.0.1:' + webPort;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const must = (value, label) => {
  if (!value) throw new Error(label);
};
const mb = (value) => (value == null ? null : +(value / 1048576).toFixed(2));
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
let server;
let chrome;
const sockets = [];

async function waitFor(url) {
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* starting */
    }
    await sleep(100);
  }
  throw new Error('Unavailable ' + url);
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
    const reply = JSON.parse(raw);
    const finish = pending.get(reply.id);
    if (finish) {
      pending.delete(reply.id);
      finish(reply);
    }
  });
  return {
    command(method, params = {}, sessionId, timeoutMs = 10000) {
      return new Promise((resolve) => {
        const next = ++id;
        const timer = setTimeout(() => {
          pending.delete(next);
          resolve({ error: 'Timed out ' + method });
        }, timeoutMs);
        pending.set(next, (reply) => {
          clearTimeout(timer);
          resolve(reply);
        });
        socket.send(
          JSON.stringify({ id: next, method, params, ...(sessionId ? { sessionId } : {}) }),
        );
      });
    },
  };
}
async function evaluate(page, expression) {
  const reply = await page.command('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (reply.error || reply.result?.exceptionDetails) throw new Error(JSON.stringify(reply));
  return reply.result?.result?.value;
}
async function ready(page) {
  for (let i = 0; i < 150; i++) {
    if (await evaluate(page, 'Boolean(window.__phase6d3Memory)')) return;
    await sleep(100);
  }
  throw new Error('Memory probe did not initialize');
}
async function call(page, method, arg) {
  const expression =
    'window.__phase6d3Memory.' +
    method +
    '(' +
    (arg === undefined ? '' : JSON.stringify(arg)) +
    ')';
  return evaluate(page, expression);
}
async function choose(page, selector, file) {
  const document = await page.command('DOM.getDocument');
  const node = await page.command('DOM.querySelector', {
    nodeId: document.result.root.nodeId,
    selector,
  });
  must(node.result?.nodeId, 'Missing ' + selector);
  const reply = await page.command('DOM.setFileInputFiles', {
    nodeId: node.result.nodeId,
    files: [file],
  });
  must(!reply.error, 'Cannot select synthetic file');
}
function files() {
  return readdirSync(downloads).filter((name) => name.endsWith('.json'));
}
async function downloaded(before) {
  for (let i = 0; i < 120; i++) {
    const names = files();
    if (names.length > before)
      return join(
        downloads,
        names.find((name) => !downloaded.names.has(name)),
      );
    await sleep(100);
  }
  throw new Error('Download did not complete');
}
downloaded.names = new Set();
async function processSample(browser) {
  const info = (await browser.command('SystemInfo.getProcessInfo')).result?.processInfo ?? [];
  const pids = info.map((entry) => entry.id).filter(Number.isSafeInteger);
  if (!pids.length) return null;
  const script =
    '$ids = @(' +
    pids.join(',') +
    '); Get-Process -Id $ids -ErrorAction SilentlyContinue | Select-Object Id,PrivateMemorySize64,WorkingSet64 | ConvertTo-Json -Compress';
  let stdout;
  try {
    ({ stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      {
        windowsHide: true,
        timeout: 15000,
      },
    ));
  } catch (error) {
    if (!error.stdout) throw error;
    stdout = error.stdout;
  }
  const rows = stdout.trim() ? JSON.parse(stdout) : [];
  const byId = new Map((Array.isArray(rows) ? rows : [rows]).map((row) => [row.Id, row]));
  const counters = info.flatMap((entry) => {
    const row = byId.get(entry.id);
    return row
      ? [
          {
            type: entry.type,
            privateBytes: row.PrivateMemorySize64,
            workingSetBytes: row.WorkingSet64,
          },
        ]
      : [];
  });
  return {
    privateTree: counters.reduce((total, row) => total + row.privateBytes, 0),
    privateRenderers: counters
      .filter((row) => row.type === 'renderer')
      .reduce((total, row) => total + row.privateBytes, 0),
    privateBrowser: counters.find((row) => row.type === 'browser')?.privateBytes ?? null,
    summedWorkingSet: counters.reduce((total, row) => total + row.workingSetBytes, 0),
    processCount: counters.length,
  };
}
async function heapSample(page) {
  const reply = await page.command('Runtime.getHeapUsage');
  return reply.result?.usedSize ?? null;
}
async function measure(page, browser, label, action) {
  const heaps = [];
  const processes = [];
  const errors = [];
  let running = true;
  const sampleHeap = async () => {
    while (running) {
      try {
        const value = await heapSample(page);
        if (value != null) heaps.push(value);
      } catch (error) {
        errors.push(String(error));
      }
      await sleep(40);
    }
  };
  const sampleProcesses = async () => {
    while (running) {
      try {
        const value = await processSample(browser);
        if (value) processes.push(value);
      } catch (error) {
        errors.push(String(error));
      }
      await sleep(300);
    }
  };
  const heapTask = sampleHeap();
  const processTask = sampleProcesses();
  const start = performance.now();
  let value;
  let actionEnded;
  try {
    value = await action();
    actionEnded = performance.now();
  } finally {
    running = false;
    await Promise.all([heapTask, processTask]);
  }
  const durationMs = Math.round(actionEnded - start);
  const endHeap = await heapSample(page);
  const endProcess = await processSample(browser);
  if (endHeap != null) heaps.push(endHeap);
  if (endProcess) processes.push(endProcess);
  return {
    label,
    durationMs,
    value,
    heapSamples: heaps.length,
    heapStartMiB: mb(heaps[0]),
    heapMaxSampleMiB: mb(Math.max(...heaps)),
    heapEndMiB: mb(endHeap),
    processSamples: processes.length,
    treePrivateMaxSampleMiB: mb(Math.max(...processes.map((row) => row.privateTree))),
    rendererPrivateMaxSampleMiB: mb(Math.max(...processes.map((row) => row.privateRenderers))),
    browserPrivateMaxSampleMiB: mb(Math.max(...processes.map((row) => row.privateBrowser ?? 0))),
    treePrivateEndMiB: mb(endProcess?.privateTree),
    samplerErrors: errors,
  };
}
async function workerHeap(browser) {
  const targets = (await browser.command('Target.getTargets')).result?.targetInfos ?? [];
  const worker = targets.find((target) => target.type === 'worker');
  if (!worker) return { status: 'unavailable', reason: 'No worker CDP target discovered' };
  const attached = await browser.command(
    'Target.attachToTarget',
    { targetId: worker.targetId, flatten: true },
    undefined,
    3000,
  );
  const sessionId = attached.result?.sessionId;
  if (!sessionId) return { status: 'unavailable', reason: 'Worker attach failed or timed out' };
  const usage = await browser.command('Runtime.getHeapUsage', {}, sessionId, 3000);
  await browser.command('Target.detachFromTarget', { sessionId }, undefined, 3000);
  return usage.result?.usedSize != null
    ? { status: 'measured', usedMiB: mb(usage.result.usedSize), targetId: worker.targetId }
    : { status: 'unavailable', reason: 'Worker Runtime.getHeapUsage failed or timed out' };
}

try {
  server = spawn(process.execPath, ['verification/calendar/serve-expo-dist.mjs'], {
    cwd: root,
    env: {
      ...process.env,
      PLANORA_WEB_DIST: join(root, 'verification/phase6d3/.web-build'),
      PLANORA_WEB_PORT: String(webPort),
    },
    stdio: 'ignore',
    windowsHide: true,
  });
  await waitFor(base + '/phase6d3-memory');
  chrome = spawn(
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--enable-precise-memory-info',
      '--js-flags=--max-old-space-size=96 --expose-gc',
      '--remote-debugging-port=' + cdpPort,
      '--user-data-dir=' + profile,
      'about:blank',
    ],
    { cwd: root, stdio: 'ignore', windowsHide: true },
  );
  await waitFor('http://127.0.0.1:' + cdpPort + '/json/version');
  const version = await (await fetch('http://127.0.0.1:' + cdpPort + '/json/version')).json();
  const browser = await connect(version.webSocketDebuggerUrl);
  const target = await (
    await fetch('http://127.0.0.1:' + cdpPort + '/json/new?about:blank', { method: 'PUT' })
  ).json();
  const page = await connect(target.webSocketDebuggerUrl);
  await page.command('Runtime.enable');
  await page.command('Page.enable');
  await page.command('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  await page.command('Page.navigate', { url: base + '/phase6d3-memory' });
  await ready(page);
  const environment = await evaluate(
    page,
    '({heapLimit:performance.memory?.jsHeapSizeLimit ?? null,deviceMemory:navigator.deviceMemory ?? null,chrome:navigator.userAgent})',
  );
  console.log('Observed disposable browser memory environment', environment);
  must(
    environment.heapLimit > 0 && environment.heapLimit <= 256 * 1048576,
    'Requested V8 cap was not observed',
  );
  const report = {
    environment: {
      host: {
        release: release(),
        totalMemoryGiB: +(totalmem() / 1073741824).toFixed(2),
        freeMemoryGiBAtStart: +(freemem() / 1073741824).toFixed(2),
      },
      browser: version.Browser,
      observedPageHeapLimitMiB: mb(environment.heapLimit),
      navigatorDeviceMemoryGiB: environment.deviceMemory,
      constraint:
        'Chrome --max-old-space-size=96; observed page JS heap limit 192 MiB; no process-tree or system RAM cap',
      workerHeap: await workerHeap(browser),
    },
    operations: [],
    safety: {},
  };
  await call(page, 'seed');
  async function cycle(label, size) {
    if (size) {
      const fixture = await call(page, 'prepare', size);
      must(fixture === size * 1048576, 'Fixture size mismatch ' + label);
    }
    const generated = await measure(page, browser, label + ':generate', () =>
      call(page, 'generate'),
    );
    must(generated.value.phase === 'generated', 'Generation failed ' + label);
    report.operations.push(generated);
    const before = files().length;
    const requested = await measure(page, browser, label + ':download', () =>
      call(page, 'download'),
    );
    must(requested.value.phase === 'download-requested', 'Download request failed ' + label);
    report.operations.push(requested);
    const file = await downloaded(before);
    downloaded.names.add(file.split(/[\\/]/).at(-1));
    const fileBytes = readFileSync(file);
    must(fileBytes.length === generated.value.generatedBytes, 'Silent truncation ' + label);
    await choose(page, '[data-testid="memory-verify-file"]', file);
    const verified = await measure(page, browser, label + ':verify', () => call(page, 'verify'));
    must(
      verified.value.phase === 'verified' && verified.value.result?.sha256 === sha(fileBytes),
      'False verification ' + label,
    );
    report.operations.push(verified);
    await choose(page, '[data-testid="memory-inspect-file"]', file);
    const inspected = await measure(page, browser, label + ':inspect', () => call(page, 'inspect'));
    must(
      inspected.value.phase === 'inspected' && inspected.value.result?.sha256 === sha(fileBytes),
      'Inspection failed ' + label,
    );
    report.operations.push(inspected);
    return { file, bytes: fileBytes, digest: sha(fileBytes) };
  }
  const small = await cycle('small', null);
  const one = await cycle('1MiB', 1);
  const three = await cycle('3MiB', 3);
  const five = await cycle('5MiB', 5);
  const beforeOversize = await call(page, 'fingerprint');
  await call(page, 'plusOne');
  const plusOneFingerprint = await call(page, 'fingerprint');
  const fileCountBeforeReject = files().length;
  const rejected = await measure(page, browser, '5MiB+1:generate', () => call(page, 'generate'));
  must(
    rejected.value.phase === 'size-exceeded' && rejected.value.result === null,
    'Oversize export accepted',
  );
  must(files().length === fileCountBeforeReject, 'Rejected export created a file');
  report.operations.push(rejected);
  const oversizeFile = join(profile, 'synthetic-over-limit.json');
  writeFileSync(oversizeFile, Buffer.concat([five.bytes, Buffer.from('x')]));
  await choose(page, '[data-testid="memory-inspect-file"]', oversizeFile);
  const rejectedInspect = await measure(page, browser, '5MiB+1:inspect', () =>
    call(page, 'inspect'),
  );
  must(
    rejectedInspect.value.phase === 'size-exceeded' && rejectedInspect.value.result === null,
    'Oversize inspection accepted',
  );
  report.operations.push(rejectedInspect);
  must(
    JSON.stringify(await call(page, 'fingerprint')) === JSON.stringify(plusOneFingerprint),
    'Local data changed after rejection',
  );
  await call(page, 'prepare', 5);
  const restoredFingerprint = await call(page, 'fingerprint');
  must(
    JSON.stringify(restoredFingerprint) === JSON.stringify(beforeOversize),
    'Fixture did not recover exact local data',
  );
  const repeats = [];
  for (let index = 1; index <= 3; index++) repeats.push(await cycle('repeat' + index, null));
  const pressureBefore = await heapSample(page);
  const pressure = await evaluate(
    page,
    'window.__syntheticPressure = new Array(2_000_000).fill(123); window.__syntheticPressure.length',
  );
  must(pressure === 2_000_000, 'Synthetic heap pressure allocation failed');
  const pressureAfter = await heapSample(page);
  const fingerprintBeforeFailures = await call(page, 'fingerprint');
  const readFailure = await measure(page, browser, 'pressure:read-failure', () =>
    call(page, 'failRead'),
  );
  must(
    readFailure.value.phase === 'verification-failed' &&
      readFailure.value.error === 'read' &&
      readFailure.value.result === null,
    'Read failure unsafe',
  );
  report.operations.push(readFailure);
  await choose(page, '[data-testid="memory-verify-file"]', three.file);
  const mismatch = await measure(page, browser, 'pressure:wrong-valid-file', () =>
    call(page, 'verify'),
  );
  must(
    mismatch.value.phase === 'verification-failed' &&
      mismatch.value.error === 'mismatch' &&
      mismatch.value.result === null,
    'Wrong file accepted',
  );
  report.operations.push(mismatch);
  await choose(page, '[data-testid="memory-verify-file"]', repeats.at(-1).file);
  const recovery = await measure(page, browser, 'pressure:recovery-verify', () =>
    call(page, 'verify'),
  );
  must(
    recovery.value.phase === 'verified' && recovery.value.result.sha256 === repeats.at(-1).digest,
    'Recovery verification failed',
  );
  report.operations.push(recovery);
  must(
    JSON.stringify(await call(page, 'fingerprint')) === JSON.stringify(fingerprintBeforeFailures),
    'Local data changed under failures',
  );
  await evaluate(page, 'window.__syntheticPressure = null');
  const beforeGc = await heapSample(page);
  const gc = await page.command('HeapProfiler.collectGarbage');
  must(!gc.error, 'Explicit GC request failed');
  await sleep(500);
  const afterGc = await heapSample(page);
  await page.command('Page.reload', { ignoreCache: false });
  await ready(page);
  const afterReloadFingerprint = await call(page, 'fingerprint');
  must(
    JSON.stringify(afterReloadFingerprint) === JSON.stringify(fingerprintBeforeFailures),
    'Synthetic data changed after reload',
  );
  report.safety = {
    smallBytes: small.bytes.length,
    oneMiBBytes: one.bytes.length,
    threeMiBBytes: three.bytes.length,
    fiveMiBBytes: five.bytes.length,
    plusOneRejected: true,
    plusOneInspectRejected: true,
    repeatedCycles: repeats.length,
    distinctDownloads: new Set(files()).size,
    noTruncation: true,
    noFalseVerification: true,
    noInvalidResultOnFailure: true,
    syntheticLocalDataPreserved: true,
    uiRecoveredAfterReadAndMismatchFailures: true,
    pressureArrayLength: pressure,
    pressureHeapBeforeMiB: mb(pressureBefore),
    pressureHeapAfterMiB: mb(pressureAfter),
    heapBeforeGcMiB: mb(beforeGc),
    heapAfterGcMiB: mb(afterGc),
    afterGcTreePrivateMiB: mb((await processSample(browser))?.privateTree),
    initialFingerprint: beforeOversize,
    pressureFingerprint: fingerprintBeforeFailures,
    afterReloadFingerprint,
  };
  const resultPath = join(root, 'verification/phase6d3/memory-results.json');
  writeFileSync(resultPath, JSON.stringify(report, null, 2) + '\n');
  console.log(
    JSON.stringify(
      { result: 'PASS', resultPath, operations: report.operations.length, safety: report.safety },
      null,
      2,
    ),
  );
} finally {
  sockets.forEach((socket) => socket.close());
  chrome?.kill();
  server?.kill();
  await sleep(500);
  const resolved = realpathSync(profile);
  const temp = realpathSync(tmpdir());
  if (resolved.startsWith(temp + sep)) rmSync(resolved, { recursive: true, force: true });
}
