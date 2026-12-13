// Verification-only Windows Chrome Job proof. No deliberate memory pressure.
import { spawn, execFile } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { freemem, totalmem, tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import WebSocket from 'ws';
import prettier from 'prettier';

const execFileAsync = promisify(execFile);
const root = resolve(import.meta.dirname, '../..');
const profile = mkdtempSync(join(tmpdir(), 'planora-phase6d3-job-'));
const downloads = join(profile, 'downloads');
const output = join(root, 'verification/phase6d3/job-object-results.json');
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
let webPort;
let cdpPort;
let base;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const stamp = () => ({ monotonicMs: +performance.now().toFixed(2), utc: new Date().toISOString() });
const mib = (bytes) => (bytes == null ? null : +(bytes / 1048576).toFixed(2));
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
const report = {
  purpose: 'ordinary synthetic Job Object membership and non-stress configuration proof',
  profileIsDisposable: true,
  browser: null,
  targets: [],
  operations: [],
  samples: [],
  processEvents: [],
  jobEvents: [],
  jobSnapshots: [],
  errors: [],
  safety: {},
  cleanup: {},
};
const sockets = [];
let server;
let chrome;
let helper;
let helperExit;
let helperOutput = '';
let helperStderr = '';
let helperWaiters = [];
let cdp;
let pageSession;
let pageTarget;
let worker;
let sampling = false;
let sampler;
let lastDownload = new Set();
let previousProcesses = new Map();
const instrumentedPids = new Set();

async function unusedLoopbackPort() {
  const listener = createServer();
  await new Promise((resolveListen, rejectListen) => {
    listener.once('error', rejectListen);
    listener.listen(0, '127.0.0.1', resolveListen);
  });
  const port = listener.address().port;
  await new Promise((resolveClose) => listener.close(resolveClose));
  return port;
}

function parseHelperOutput(data) {
  helperOutput += String(data);
  for (;;) {
    const index = helperOutput.indexOf('\n');
    if (index < 0) break;
    const line = helperOutput.slice(0, index).trim();
    helperOutput = helperOutput.slice(index + 1);
    if (!line) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      report.errors.push({ ...stamp(), phase: 'helper-json', line });
      continue;
    }
    event.observedByDriver = stamp();
    report.jobEvents.push(event);
    if (event.kind === 'snapshot' || event.kind === 'before-stop') {
      report.jobSnapshots.push(event);
      for (const entry of event.value.listed ?? []) instrumentedPids.add(entry.pid);
    }
    if (event.kind === 'fatal')
      report.errors.push({ ...stamp(), phase: 'helper', error: event.value.error });
    for (const waiter of helperWaiters) if (waiter.kind === event.kind) waiter.resolve(event);
    helperWaiters = helperWaiters.filter((waiter) => waiter.kind !== event.kind);
  }
}
function waitForHelper(kind, timeoutMs = 15000) {
  const found = report.jobEvents.find((event) => event.kind === kind);
  if (found) return Promise.resolve(found);
  return new Promise((resolveWait, rejectWait) => {
    const timer = setTimeout(() => {
      helperWaiters = helperWaiters.filter((waiter) => waiter.resolve !== finish);
      rejectWait(new Error(`Helper ${kind} event unavailable`));
    }, timeoutMs);
    const finish = (event) => {
      clearTimeout(timer);
      resolveWait(event);
    };
    helperWaiters.push({ kind, resolve: finish });
  });
}
function latestJobSnapshot() {
  return report.jobSnapshots.at(-1)?.value ?? null;
}

async function waitFor(url) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (
      helper &&
      report.jobEvents.some((event) => event.kind === 'process-exited' || event.kind === 'fatal')
    )
      throw new Error('Disposable Chrome exited before CDP startup completed');
    if (helper && report.helperExit)
      throw new Error('Job helper exited before CDP startup completed');
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(600) });
      if (response.ok) return response;
    } catch {
      // Service not ready.
    }
    await sleep(100);
  }
  throw new Error(`Unavailable: ${url}`);
}
async function connect(url) {
  const socket = new WebSocket(url);
  sockets.push(socket);
  await new Promise((resolveOpen, rejectOpen) => {
    socket.once('open', resolveOpen);
    socket.once('error', rejectOpen);
  });
  let nextId = 0;
  const pending = new Map();
  const listeners = new Set();
  socket.on('message', (raw) => {
    const message = JSON.parse(String(raw));
    if (message.id !== undefined) {
      const finish = pending.get(message.id);
      if (finish) {
        pending.delete(message.id);
        finish(message);
      }
    } else for (const listener of listeners) listener(message);
  });
  socket.on('close', () => {
    for (const finish of pending.values()) finish({ error: { message: 'CDP socket closed' } });
    pending.clear();
  });
  return {
    onEvent(listener) {
      listeners.add(listener);
    },
    async command(method, params = {}, sessionId, timeoutMs = 8000) {
      const id = ++nextId;
      const response = await new Promise((resolveReply) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          resolveReply({ error: { message: `Timed out: ${method}`, timeout: true } });
        }, timeoutMs);
        pending.set(id, (reply) => {
          clearTimeout(timer);
          resolveReply(reply);
        });
        socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      });
      if (response.error) {
        report.errors.push({
          ...stamp(),
          method,
          sessionId: sessionId ?? null,
          error: response.error,
        });
      }
      return response;
    },
  };
}
function recordTarget(event, info, sessionId, envelopeSessionId) {
  const row = {
    event,
    ...stamp(),
    type: info?.type ?? null,
    targetId: info?.targetId ?? null,
    sessionId: sessionId ?? null,
    parentSessionId: envelopeSessionId ?? null,
    url: info?.url ?? null,
  };
  report.targets.push(row);
  if (info?.type === 'worker' && envelopeSessionId === pageSession) {
    if (event === 'attached') worker = { ...row, active: true };
    if (event === 'detached' && worker?.targetId === info.targetId) worker.active = false;
  }
  if (event === 'Target.targetDestroyed' && worker?.targetId === info?.targetId)
    worker.active = false;
}
async function requireCommand(method, params = {}, sessionId, timeoutMs) {
  const reply = await cdp.command(method, params, sessionId, timeoutMs);
  if (reply.error) throw new Error(`${method}: ${JSON.stringify(reply.error)}`);
  return reply.result;
}
async function evaluate(expression, sessionId = pageSession) {
  const result = await requireCommand(
    'Runtime.evaluate',
    { expression, awaitPromise: true, returnByValue: true },
    sessionId,
  );
  if (result.exceptionDetails) throw new Error(`Evaluation failed: ${expression}`);
  return result.result?.value;
}
async function call(method, arg) {
  return evaluate(
    `window.__phase6d3Memory.${method}(${arg === undefined ? '' : JSON.stringify(arg)})`,
  );
}
async function ready() {
  for (let attempt = 0; attempt < 150; attempt++) {
    try {
      if (await evaluate('Boolean(window.__phase6d3Memory)')) return;
    } catch {
      // Navigation is in progress.
    }
    await sleep(100);
  }
  throw new Error('Memory probe did not initialize');
}
async function choose(selector, file) {
  const document = await requireCommand('DOM.getDocument', {}, pageSession);
  const node = await requireCommand(
    'DOM.querySelector',
    { nodeId: document.root.nodeId, selector },
    pageSession,
  );
  assert(node.nodeId, `Missing ${selector}`);
  await requireCommand(
    'DOM.setFileInputFiles',
    { nodeId: node.nodeId, files: [file] },
    pageSession,
  );
}
async function downloaded(before) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const names = readdirSync(downloads).filter((name) => name.endsWith('.json'));
    if (names.length > before) {
      const name = names.find((candidate) => !lastDownload.has(candidate));
      if (name) {
        lastDownload.add(name);
        return join(downloads, name);
      }
    }
    await sleep(100);
  }
  throw new Error('Download did not finish');
}
async function processSample() {
  const info = (await requireCommand('SystemInfo.getProcessInfo')).processInfo ?? [];
  const browserPid = info.find((entry) => entry.type === 'browser')?.id;
  assert(Number.isInteger(browserPid), 'CDP omitted browser PID');
  assert(browserPid === chrome.pid, 'CDP browser PID differs from suspended Job root');
  const { stdout } = await execFileAsync(
    'powershell.exe',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      join(root, 'verification/phase6d3/process-snapshot.ps1'),
      '-RootPid',
      String(browserPid),
    ],
    { windowsHide: true, timeout: 15000 },
  );
  const osRows = JSON.parse(stdout.trim());
  const cdpAfter = (await requireCommand('SystemInfo.getProcessInfo')).processInfo ?? [];
  const osById = new Map(osRows.map((row) => [row.id, row]));
  const cdpById = new Map(info.map((row) => [row.id, row]));
  const cdpAfterIds = new Set(cdpAfter.map((row) => row.id));
  const missingFromOs = info.filter((row) => !osById.has(row.id)).map((row) => row.id);
  const missingFromCdp = osRows.filter((row) => !cdpById.has(row.id)).map((row) => row.id);
  const stableCdpMissingFromOs = missingFromOs.filter((id) => cdpAfterIds.has(id));
  const now = stamp();
  const jobAtSample = latestJobSnapshot();
  const jobIdsAtSample = new Set(jobAtSample?.listed?.map((row) => row.pid) ?? []);
  const currentProcesses = new Map(osRows.map((row) => [row.id, row]));
  for (const row of osRows) {
    instrumentedPids.add(row.id);
    if (!previousProcesses.has(row.id))
      report.processEvents.push({
        ...now,
        event: 'observed-new',
        id: row.id,
        parentId: row.parentId,
      });
    else if (previousProcesses.get(row.id).parentId !== row.parentId)
      report.processEvents.push({
        ...now,
        event: 'reparented',
        id: row.id,
        from: previousProcesses.get(row.id).parentId,
        to: row.parentId,
      });
  }
  for (const row of previousProcesses.values())
    if (!currentProcesses.has(row.id))
      report.processEvents.push({ ...now, event: 'no-longer-observed', id: row.id });
  previousProcesses = currentProcesses;
  return {
    ...now,
    browserPid,
    spawnedChromePid: chrome?.pid ?? null,
    processes: osRows.map((row) => ({
      ...row,
      cdpType: cdpById.get(row.id)?.type ?? null,
      inLatestJobList: jobIdsAtSample.has(row.id),
    })),
    cdpProcesses: info.map((row) => ({
      id: row.id,
      type: row.type,
      inLatestJobList: jobIdsAtSample.has(row.id),
    })),
    latestJobSnapshotUtc: report.jobSnapshots.at(-1)?.utc ?? null,
    missingFromOs,
    stableCdpMissingFromOs,
    missingFromCdp,
    treePrivateBytes: osRows.reduce((total, row) => total + row.privateBytes, 0),
    treeWorkingSetBytes: osRows.reduce((total, row) => total + row.workingSetBytes, 0),
  };
}
async function heapSample(label) {
  const sample = { ...stamp(), label, page: null, worker: null, wasmLinearBytes: null };
  const [page, usage] = await Promise.all([
    cdp.command('Runtime.getHeapUsage', {}, pageSession, 5000),
    worker?.active && worker.sessionId
      ? cdp.command('Runtime.getHeapUsage', {}, worker.sessionId, 5000)
      : Promise.resolve(null),
  ]);
  if (page.result) sample.page = page.result;
  if (usage?.result) sample.worker = usage.result;
  sample.durationMs = +(performance.now() - sample.monotonicMs).toFixed(2);
  report.samples.push(sample);
  return sample;
}
async function probeWasmMemory() {
  if (!worker?.active) return { available: false, reason: 'worker detached' };
  const sessionId = worker.sessionId;
  try {
    const prototype = await requireCommand(
      'Runtime.evaluate',
      {
        expression: 'WebAssembly.Memory.prototype',
        objectGroup: 'planora-wasm-probe',
      },
      sessionId,
    );
    const objectId = prototype.result?.objectId;
    if (!objectId) return { available: false, reason: 'WASM prototype object unavailable' };
    const objects = await requireCommand(
      'Runtime.queryObjects',
      { prototypeObjectId: objectId, objectGroup: 'planora-wasm-probe' },
      sessionId,
    );
    const inspected = await requireCommand(
      'Runtime.callFunctionOn',
      {
        objectId: objects.objects.objectId,
        functionDeclaration: 'function() { return this.map(memory => memory.buffer.byteLength); }',
        returnByValue: true,
      },
      sessionId,
    );
    const lengths = inspected.result?.value;
    return {
      available: Array.isArray(lengths) && lengths.length > 0,
      byteLengths: lengths ?? null,
      method: 'Runtime.queryObjects(WebAssembly.Memory.prototype)',
    };
  } catch (error) {
    return { available: false, reason: String(error) };
  } finally {
    await cdp.command(
      'Runtime.releaseObjectGroup',
      { objectGroup: 'planora-wasm-probe' },
      sessionId,
    );
  }
}
async function sampleLoop() {
  let due = performance.now();
  while (sampling) {
    try {
      await heapSample('interval');
    } catch (error) {
      report.errors.push({ ...stamp(), phase: 'heap-sampler', error: String(error) });
    }
    due += 50;
    await sleep(Math.max(0, due - performance.now()));
  }
}
async function observe(label, action) {
  const start = stamp();
  const before = await heapSample(`${label}:before`);
  const result = await action();
  const end = stamp();
  const after = await heapSample(`${label}:after`);
  const process = await processSample();
  report.operations.push({
    label,
    start,
    end,
    durationMs: +(end.monotonicMs - start.monotonicMs).toFixed(2),
    beforeSampleIndex: report.samples.indexOf(before),
    afterSampleIndex: report.samples.indexOf(after),
    process,
    outcome: result?.phase ?? 'completed',
  });
  return result;
}
async function cycle(label, sizeMiB) {
  if (sizeMiB) {
    const prepared = await call('prepare', sizeMiB);
    assert(prepared === sizeMiB * 1048576, `${label} fixture size mismatch`);
  }
  const generated = await observe(`${label}:generate`, () => call('generate'));
  assert(generated.phase === 'generated', `${label} generation failed`);
  const beforeCount = readdirSync(downloads).filter((name) => name.endsWith('.json')).length;
  const requested = await observe(`${label}:download`, () => call('download'));
  assert(requested.phase === 'download-requested', `${label} download request failed`);
  const file = await downloaded(beforeCount);
  const bytes = readFileSync(file);
  assert(bytes.length === generated.generatedBytes, `${label} file truncated`);
  await choose('[data-testid="memory-verify-file"]', file);
  const verified = await observe(`${label}:verify`, () => call('verify'));
  assert(
    verified.phase === 'verified' && verified.result?.sha256 === hash(bytes),
    `${label} verification failed`,
  );
  await choose('[data-testid="memory-inspect-file"]', file);
  const inspected = await observe(`${label}:inspect`, () => call('inspect'));
  assert(
    inspected.phase === 'inspected' && inspected.result?.sha256 === hash(bytes),
    `${label} inspection failed`,
  );
  return { bytes: bytes.length, sha256: hash(bytes) };
}

let failed = false;
try {
  assert(existsSync(chromePath), 'Windows Chrome unavailable');
  assert(
    existsSync(join(root, 'verification/phase6d3/.web-build/phase6d3-memory.html')),
    'Build isolated route first',
  );
  mkdirSync(downloads);
  webPort = await unusedLoopbackPort();
  base = `http://127.0.0.1:${webPort}`;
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
  server.on('exit', (code, signal) => {
    report.serverExit = { ...stamp(), code, signal };
  });
  await waitFor(`${base}/phase6d3-memory`);
  report.hostMemory = { totalBytes: totalmem(), freeBeforeBytes: freemem() };
  cdpPort = await unusedLoopbackPort();
  helper = spawn(
    'dotnet',
    [join(root, '.tooling/phase6d3-job/JobProof.dll'), chromePath, profile, String(cdpPort)],
    {
      cwd: root,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );
  helper.stdout.on('data', parseHelperOutput);
  helper.stderr.on('data', (data) => {
    helperStderr += String(data);
  });
  helperExit = new Promise((resolveExit) =>
    helper.once('exit', (code, signal) => {
      report.helperExit = { ...stamp(), code, signal };
      resolveExit({ code, signal });
    }),
  );
  const created = await waitForHelper('created');
  assert(
    created.value.suspended && created.value.assignedBeforeResume,
    'Chrome was not assigned before resume',
  );
  instrumentedPids.add(created.value.pid);
  await waitForHelper('resumed');
  chrome = { pid: created.value.pid };
  await waitFor(`http://127.0.0.1:${cdpPort}/json/version`);
  const version = await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json();
  report.browser = { version: version.Browser, spawnedPid: chrome.pid, cdpPort, profile };
  cdp = await connect(version.webSocketDebuggerUrl);
  const browserProcessInfo = (await requireCommand('SystemInfo.getProcessInfo')).processInfo ?? [];
  assert(
    browserProcessInfo.find((entry) => entry.type === 'browser')?.id === chrome.pid,
    'CDP endpoint does not belong to the newly assigned Chrome root',
  );
  cdp.onEvent((event) => {
    if (event.method === 'Target.attachedToTarget') {
      const { targetInfo, sessionId } = event.params;
      recordTarget('attached', targetInfo, sessionId, event.sessionId);
    } else if (event.method === 'Target.detachedFromTarget') {
      const { targetId, sessionId } = event.params;
      recordTarget(
        'detached',
        { targetId, type: worker?.targetId === targetId ? 'worker' : null, url: worker?.url },
        sessionId,
        event.sessionId,
      );
    } else if (
      event.method === 'Target.targetCreated' ||
      event.method === 'Target.targetDestroyed'
    ) {
      recordTarget(
        event.method,
        event.params?.targetInfo ?? { targetId: event.params?.targetId },
        null,
        event.sessionId,
      );
    }
  });
  await requireCommand('Target.setDiscoverTargets', { discover: true });
  const target = await (
    await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: 'PUT' })
  ).json();
  pageTarget = target.id;
  pageSession = (
    await requireCommand('Target.attachToTarget', { targetId: pageTarget, flatten: true })
  ).sessionId;
  await requireCommand('Runtime.enable', {}, pageSession);
  await requireCommand('Page.enable', {}, pageSession);
  await requireCommand(
    'Target.setAutoAttach',
    { autoAttach: true, waitForDebuggerOnStart: false, flatten: true },
    pageSession,
  );
  await requireCommand('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: downloads,
  });
  await requireCommand('Page.navigate', { url: `${base}/phase6d3-memory` }, pageSession);
  await ready();
  await call('seed');
  for (let attempt = 0; attempt < 40 && !worker?.active; attempt++) await sleep(100);
  const discovered = (await requireCommand('Target.getTargets')).targetInfos;
  report.discovery = discovered.map((entry) => ({
    type: entry.type,
    targetId: entry.targetId,
    url: entry.url,
  }));
  if (worker?.active) {
    await requireCommand('Runtime.enable', {}, worker.sessionId);
    const isolate = await cdp.command('Runtime.getIsolateId', {}, worker.sessionId);
    worker.isolateId = isolate.result?.id ?? null;
    const context = await cdp.command(
      'Runtime.evaluate',
      {
        expression:
          '({url:location.href,hasSqliteGlobal:Boolean(globalThis.sqlite3),wasmBytes:globalThis.sqlite3?.wasm?.memory?.buffer?.byteLength ?? null})',
        returnByValue: true,
      },
      worker.sessionId,
    );
    worker.context = context.result?.result?.value ?? null;
    const scripts = [];
    cdp.onEvent((event) => {
      if (event.sessionId === worker?.sessionId && event.method === 'Debugger.scriptParsed')
        scripts.push({ scriptId: event.params.scriptId, url: event.params.url });
    });
    await cdp.command('Debugger.enable', {}, worker.sessionId);
    worker.scriptUrls = scripts.map((entry) => entry.url);
    const source = scripts.find((entry) => entry.url.startsWith('blob:')) ?? scripts[0];
    if (source) {
      const script = await cdp.command(
        'Debugger.getScriptSource',
        { scriptId: source.scriptId },
        worker.sessionId,
      );
      const text = script.result?.scriptSource ?? '';
      worker.scriptEvidence = {
        sourceSha256: text ? hash(Buffer.from(text)) : null,
        containsSqlite: /sqlite/i.test(text),
        containsWorker: /worker/i.test(text),
        sourceBytes: Buffer.byteLength(text),
      };
    }
    report.worker = { ...worker };
  }
  assert(report.worker?.sessionId, 'SQLite worker did not auto-attach');
  assert(
    report.worker.scriptUrls.some((url) => url.includes('/_expo/static/js/web/worker-')) &&
      report.worker.scriptUrls.some((url) => url.includes('/expo-sqlite/web/wa-sqlite/')),
    'Attached worker lacks Expo SQLite bundle/WASM evidence',
  );
  const pageIsolate = await cdp.command('Runtime.getIsolateId', {}, pageSession);
  report.page = {
    targetId: pageTarget,
    sessionId: pageSession,
    isolateId: pageIsolate.result?.id ?? null,
  };
  assert(
    report.worker.isolateId &&
      report.page.isolateId &&
      report.worker.isolateId !== report.page.isolateId,
    'Worker and page isolate attribution was not proven',
  );
  report.safety.initialFingerprint = await call('fingerprint');
  report.wasmProbe = await probeWasmMemory();
  await waitForHelper('snapshot');
  const initialJob = latestJobSnapshot();
  assert(
    initialJob?.listed?.some((entry) => entry.pid === chrome.pid && entry.inJob === true),
    'Root Job membership not observed',
  );
  assert(initialJob.escaped.length === 0, 'OS descendant outside Job at baseline');
  report.safety.unlimitedMembership = {
    ...stamp(),
    activeProcesses: initialJob.listed.length,
    flags: initialJob.flags,
    peakJobMemoryUsedBytes: initialJob.peakJobMemoryUsedBytes,
  };
  report.idleBaseline = { heap: await heapSample('idle:before'), process: await processSample() };
  sampling = true;
  sampler = sampleLoop();
  report.safety.small = await cycle('small');
  const afterSmallJob = latestJobSnapshot();
  assert(
    afterSmallJob?.listed?.length > 0 && afterSmallJob.escaped.length === 0,
    'Uncapped small workflow lost Job coverage',
  );
  report.hostMemory.freeBeforeLimitBytes = freemem();
  if (
    report.hostMemory.freeBeforeLimitBytes >= 6 * 1073741824 &&
    afterSmallJob.peakJobMemoryUsedBytes < 1536 * 1048576
  ) {
    helper.stdin.write('limit2048\n');
    const readback = await waitForHelper('limit-readback');
    report.safety.limitReadback = readback.value;
  } else {
    report.safety.limitSkipped = 'Host free memory below 6 GiB or Job peak above 1536 MiB';
  }
  report.safety.fiveMiB = await cycle('5MiB', 5);
  sampling = false;
  await sampler;
  await sleep(1000);
  report.idleRecovery = { heap: await heapSample('idle:after'), process: await processSample() };
  report.safety.beforeReloadFingerprint = await call('fingerprint');
  await requireCommand('Page.reload', { ignoreCache: false }, pageSession);
  await ready();
  report.safety.afterReloadFingerprint = await call('fingerprint');
  assert(
    JSON.stringify(report.safety.beforeReloadFingerprint) ===
      JSON.stringify(report.safety.afterReloadFingerprint),
    'Synthetic data changed after reload',
  );
  report.reload = {
    at: stamp(),
    workerBefore: report.worker,
    activeWorkerAfter: worker ? { ...worker } : null,
  };
  if (worker?.active) {
    const sample = await heapSample('reload:worker');
    report.reload.workerHeapAvailable = sample.worker?.usedSize != null;
  }
  assert(
    report.reload.activeWorkerAfter?.targetId !== report.reload.workerBefore?.targetId &&
      report.reload.workerHeapAvailable,
    'Worker recreation or post-reload heap query was not proven',
  );
  report.safety.syntheticDataPreserved = true;
  report.safety.distinctDownloads = lastDownload.size;
  console.log('Instrumentation proof completed', {
    operations: report.operations.length,
    worker: report.worker?.context?.url ?? null,
  });
} catch (error) {
  failed = true;
  report.errors.push({ ...stamp(), phase: 'fatal', error: String(error), stack: error?.stack });
  console.error(error);
} finally {
  sampling = false;
  if (sampler) await sampler;
  for (const socket of sockets) socket.close();
  if (helper && !report.helperExit) {
    try {
      helper.stdin.write('stop\n');
    } catch {
      /* helper may have exited */
    }
    await Promise.race([helperExit, sleep(5000)]);
  }
  if (helper && !report.helperExit) {
    report.errors.push({
      ...stamp(),
      phase: 'cleanup',
      error:
        'Helper did not exit after stop request; terminating exact helper PID to close disposable Job handle',
    });
    helper.kill();
    await Promise.race([helperExit, sleep(5000)]);
    failed = true;
  }
  if (server) server.kill();
  await sleep(1000);
  report.helperStderr = helperStderr.slice(-4000);
  const chromeLog = join(profile, 'chrome.log');
  if (existsSync(chromeLog)) report.browserLogTail = readFileSync(chromeLog, 'utf8').slice(-4000);
  const knownIds = [...instrumentedPids];
  if (knownIds.length) {
    try {
      const { stdout } = await execFileAsync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `$ids=@(${knownIds.join(',')}); @(Get-Process -Id $ids -ErrorAction SilentlyContinue | Where-Object ProcessName -eq chrome | Select-Object -ExpandProperty Id) | ConvertTo-Json -Compress`,
        ],
        { windowsHide: true, timeout: 5000 },
      );
      const parsed = stdout.trim() ? JSON.parse(stdout.trim()) : [];
      report.cleanup.knownChromePidsStillRunning = Array.isArray(parsed)
        ? parsed
        : parsed == null
          ? []
          : [parsed];
    } catch (error) {
      report.cleanup.knownChromePidsStillRunning = null;
      report.errors.push({ ...stamp(), phase: 'cleanup-pid-check', error: String(error) });
    }
  }
  const resolved = realpathSync(profile);
  const temp = realpathSync(tmpdir());
  if (
    resolved.startsWith(temp + sep) &&
    report.helperExit &&
    Array.isArray(report.cleanup.knownChromePidsStillRunning) &&
    report.cleanup.knownChromePidsStillRunning.length === 0
  ) {
    try {
      rmSync(resolved, { recursive: true, force: true });
      report.cleanup.profileRemoved = true;
    } catch (error) {
      report.cleanup.profileRemoved = false;
      report.errors.push({ ...stamp(), phase: 'cleanup', error: String(error), path: resolved });
    }
  } else {
    report.cleanup.profileRemoved = false;
    report.errors.push({
      ...stamp(),
      phase: 'cleanup',
      error: 'Profile outside temp or disposable Chrome processes still running',
      path: resolved,
    });
  }
  report.cleanup.chromeExited = report.jobEvents.some(
    (event) => event.kind === 'cleanup' && event.value.rootWait === 0 && event.value.jobEmpty,
  );
  report.cleanup.serverExited = Boolean(report.serverExit);
  const heap = report.samples;
  const process = [
    report.idleBaseline?.process,
    ...report.operations.map((entry) => entry.process),
    report.idleRecovery?.process,
  ].filter(Boolean);
  const max = (values) => Math.max(0, ...values.filter(Number.isFinite));
  const maxOrNull = (values) => {
    const present = values.filter(Number.isFinite);
    return present.length ? max(present) : null;
  };
  const gaps = heap.slice(1).map((entry, index) => entry.monotonicMs - heap[index].monotonicMs);
  const jobGaps = report.jobSnapshots
    .slice(1)
    .map((entry, index) => entry.monotonicMs - report.jobSnapshots[index].monotonicMs);
  const sampleSpanSeconds =
    heap.length > 1 ? (heap.at(-1).monotonicMs - heap[0].monotonicMs) / 1000 : null;
  const jobSpanSeconds =
    report.jobSnapshots.length > 1
      ? (report.jobSnapshots.at(-1).monotonicMs - report.jobSnapshots[0].monotonicMs) / 1000
      : null;
  report.summary = {
    pageHeapSamples: heap.filter((entry) => Number.isFinite(entry.page?.usedSize)).length,
    workerHeapSamples: heap.filter((entry) => Number.isFinite(entry.worker?.usedSize)).length,
    processSnapshots: process.length,
    jobSnapshots: report.jobSnapshots.length,
    jobProcessEvents: report.jobEvents.filter((event) => event.kind === 'notification').length,
    maxHeapSampleGapMs: +max(gaps).toFixed(2),
    heapSamplesPerSecond: sampleSpanSeconds
      ? +((heap.length - 1) / sampleSpanSeconds).toFixed(2)
      : null,
    estimatedMissed50msHeapSlots: gaps.reduce(
      (total, gap) => total + Math.max(0, Math.round(gap / 50) - 1),
      0,
    ),
    maxHeapQueryDurationMs: maxOrNull(heap.map((entry) => entry.durationMs)),
    maxJobSnapshotGapMs: jobGaps.length ? +max(jobGaps).toFixed(2) : null,
    jobSnapshotsPerSecond: jobSpanSeconds
      ? +((report.jobSnapshots.length - 1) / jobSpanSeconds).toFixed(2)
      : null,
    pageUsedJsHeapMaxSampleMiB: mib(maxOrNull(heap.map((entry) => entry.page?.usedSize))),
    pageAllocatedJsHeapMaxSampleMiB: mib(maxOrNull(heap.map((entry) => entry.page?.totalSize))),
    workerUsedJsHeapMaxSampleMiB: mib(maxOrNull(heap.map((entry) => entry.worker?.usedSize))),
    workerAllocatedJsHeapMaxSampleMiB: mib(maxOrNull(heap.map((entry) => entry.worker?.totalSize))),
    treePrivateMaxSampleMiB: mib(maxOrNull(process.map((entry) => entry.treePrivateBytes))),
    treeWorkingSetSumMaxSampleMiB: mib(
      maxOrNull(process.map((entry) => entry.treeWorkingSetBytes)),
    ),
    stableCdpPidsAbsentFromOs: [
      ...new Set(process.flatMap((entry) => entry.stableCdpMissingFromOs)),
    ],
    osDescendantsAbsentFromCdp: [...new Set(process.flatMap((entry) => entry.missingFromCdp))],
    maxObservedProcessCount: maxOrNull(process.map((entry) => entry.processes.length)),
    jobCommittedMaxSampleMiB: mib(
      maxOrNull(report.jobSnapshots.map((entry) => entry.value.jobCommittedBytes)),
    ),
    kernelPeakJobMemoryMiB: mib(
      maxOrNull(report.jobSnapshots.map((entry) => entry.value.peakJobMemoryUsedBytes)),
    ),
    jobEscapePids: [...new Set(report.jobSnapshots.flatMap((entry) => entry.value.escaped ?? []))],
    unlistedOsDescendants: [
      ...new Set(
        report.jobSnapshots.flatMap(
          (entry) => entry.value.unlistedDescendants?.map((item) => item.pid) ?? [],
        ),
      ),
    ],
    jobPidsNotConfirmedMembers: [
      ...new Set(
        report.jobSnapshots.flatMap((entry) =>
          entry.value.listed.filter((item) => item.inJob !== true).map((item) => item.pid),
        ),
      ),
    ],
  };
  report.counterSemantics = {
    usedSize: 'CDP Runtime.getHeapUsage used JavaScript bytes for the target isolate; sampled',
    totalSize: 'CDP allocated JavaScript heap bytes for the target isolate; sampled',
    wasmLinearBytes:
      'Runtime.queryObjects probe of worker WebAssembly.Memory; objects may not expose all native/WASM allocations',
    privateBytes:
      'Get-Process PrivateMemorySize64; private committed bytes for a disposable descendant PID; sampled',
    committedMemory:
      'JobObjectMemoryUsageInformation class 28; current Job commit, implementation used by Microsoft hcsshim but absent from public QueryInformationJobObject table',
    workingSetBytes:
      'Get-Process WorkingSet64; resident set per PID; summed sets may double-count shared pages',
    kernelPeak:
      'QueryInformationJobObject JobObjectExtendedLimitInformation PeakJobMemoryUsed; kernel-maintained high-water mark',
  };
  report.completed = stamp();
  report.status = failed ? 'FAILED' : 'COMPLETED';
  writeFileSync(output, await prettier.format(JSON.stringify(report), { parser: 'json' }));
  console.log(`Machine-readable results: ${output}`);
}
if (failed) process.exitCode = 1;
