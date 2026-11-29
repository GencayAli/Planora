// Disposable installed-Web synthetic full-replacement restore probe.
import { spawn } from 'node:child_process';
import { basename, join, sep } from 'node:path';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import WebSocket from 'ws';

const profile = mkdtempSync(join(tmpdir(), 'planora-phase6c2c1-'));
const root = realpathSync('.');
const webPort = 47336;
const cdpPort = 9376;
const base = `http://127.0.0.1:${webPort}`;
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const server = spawn(process.execPath, ['verification/calendar/serve-expo-dist.mjs'], {
  cwd: root,
  env: { ...process.env, PLANORA_WEB_PORT: String(webPort) },
  stdio: 'ignore',
  windowsHide: true,
});
let chrome;
const sockets = [];
const assert = (condition, label) => {
  if (!condition) throw new Error(label);
};

async function waitFor(url) {
  for (let attempt = 0; attempt < 120; attempt++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* startup */
    }
    await pause(100);
  }
  throw new Error(`Unavailable ${url}`);
}
async function browser() {
  chrome = spawn(
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--enable-precise-memory-info',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    { cwd: root, stdio: 'ignore', windowsHide: true },
  );
  await waitFor(`http://127.0.0.1:${cdpPort}/json/version`);
}
async function stopBrowser() {
  for (const socket of sockets) socket.close();
  const child = chrome;
  chrome = undefined;
  if (child?.exitCode === null) {
    child.kill();
    await Promise.race([new Promise((done) => child.once('exit', done)), pause(3000)]);
  }
  await pause(200);
}
async function connect(url) {
  const socket = new WebSocket(url);
  sockets.push(socket);
  await new Promise((done, fail) => {
    socket.once('open', done);
    socket.once('error', fail);
  });
  let nextId = 0;
  const pending = new Map();
  socket.on('message', (raw) => {
    const message = JSON.parse(raw);
    const request = pending.get(message.id);
    if (request) {
      clearTimeout(request.timer);
      request.resolve(message);
      pending.delete(message.id);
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
    command(method, params = {}, timeoutMs = 180_000) {
      return new Promise((resolve, reject) => {
        const id = ++nextId;
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`CDP timeout: ${method}`));
        }, timeoutMs);
        pending.set(id, { resolve, reject, timer });
        socket.send(JSON.stringify({ id, method, params }));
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
  if (reply.error) throw new Error(JSON.stringify(reply.error));
  if (reply.result?.exceptionDetails)
    throw new Error(JSON.stringify(reply.result.exceptionDetails));
  return reply.result?.result?.value;
}
async function until(page, expression, label) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const value = await evaluate(page, expression);
    if (value) return value;
    await pause(100);
  }
  throw new Error(`Timed out: ${label}`);
}
async function openTab() {
  const target = await (
    await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: 'PUT' })
  ).json();
  const page = await connect(target.webSocketDebuggerUrl);
  await page.command('Runtime.enable');
  await page.command('Page.enable');
  await page.command('HeapProfiler.enable');
  await page.command('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__phase6c2c1Workers=0; const WorkerBase=window.Worker;
      window.Worker=class extends WorkerBase { constructor(...args) {
        window.__phase6c2c1Workers++; super(...args);
      }};`,
  });
  await page.command('Page.navigate', { url: `${base}/phase6c2c1-probe` });
  return { target, page };
}
async function ready(page) {
  await until(
    page,
    `!!window.__phase6c2c1 && !!document.querySelector('[data-testid="new-notebook"]')`,
    'probe and Notes',
  );
}
async function state(page) {
  return evaluate(page, 'window.__phase6c2c1.state()');
}
async function click(page, id) {
  assert(
    await evaluate(
      page,
      `(() => { const node=document.querySelector('[data-testid="${id}"]');
      if(!node) return false; node.click(); return true; })()`,
    ),
    `Missing ${id}`,
  );
}
async function input(page, id, value) {
  assert(
    await evaluate(
      page,
      `(() => { const node=document.querySelector('[data-testid="${id}"]');
      if(!node) return false;
      const proto=node.tagName==='TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto,'value').set.call(node,${JSON.stringify(value)});
      node.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`,
    ),
    `Missing ${id}`,
  );
}
async function createNote(page, kind, title) {
  await click(page, `new-${kind}`);
  await until(
    page,
    `!!document.querySelector('[data-testid="note-create-input"]')`,
    'create input',
  );
  await input(page, 'note-create-input', title);
  await click(page, 'note-create-save');
  await until(
    page,
    `document.body.innerText.includes(${JSON.stringify(title)}) && !document.querySelector('[data-testid="note-create-input"]')`,
    `create ${kind}`,
  );
}
function assertRows(value, label) {
  assert(
    value.phase === 'FINALIZED' && value.setting === 'digital-workspace',
    `${label} phase/Settings`,
  );
  assert(value.rows.calendarAppointments[0]?.title === `${label} calendar`, `${label} Calendar`);
  assert(
    value.rows.calendarAppointments[0]?.startUtcMs === '9007199254740993' &&
      value.rows.calendarAppointments[0]?.deletedAtUtcMs === '2',
    `${label} exact integer/tombstone`,
  );
  assert(
    value.rows.notesNotebooks[0]?.title === `${label} notebook` &&
      value.rows.notesPages[0]?.contentText === `${label} Unicode 😀\nRestored`,
    `${label} Notes`,
  );
  assert(
    value.rows.tasksItems.length === 1 && value.rows.tasksItems[0]?.title === `${label} task`,
    `${label} Tasks replacement`,
  );
}
async function terminateAndReopen(page, label) {
  await until(page, `window.__phase6c2c1Reached === ${JSON.stringify(label)}`, label);
  const pid = chrome.pid;
  await stopBrowser();
  await browser();
  const next = await openTab();
  await ready(next.page);
  return { pid, next };
}

try {
  await waitFor(base);
  await browser();
  let owner = await openTab();
  await ready(owner.page);
  await evaluate(owner.page, 'window.__phase6c2c1.seed()');
  await owner.page.command('Page.reload', { ignoreCache: true });
  await ready(owner.page);
  await createNote(owner.page, 'notebook', 'Original notebook');
  await click(owner.page, 'open-notebook');
  await createNote(owner.page, 'section', 'Original section');
  await click(owner.page, 'open-section');
  await createNote(owner.page, 'page', 'Original page');
  await click(owner.page, 'open-page');
  await click(owner.page, 'open-editor');
  await until(owner.page, `!!document.querySelector('[data-testid="note-text"]')`, 'editor');
  assert(
    (await evaluate(owner.page, 'window.__phase6c2c1.invalidInput()')).includes('Error'),
    'Invalid input was accepted',
  );
  await owner.page.command('Network.enable');
  await owner.page.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  const restored = await evaluate(
    owner.page,
    `(() => { const node=document.querySelector('[data-testid="note-text"]');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(node,'Pending Unicode 😀');
      node.dispatchEvent(new Event('input',{bubbles:true}));
      return window.__phase6c2c1.restore(3); })()`,
  );
  assert(restored.phase === 'FINALIZED', 'Source-3 synthetic restore failed');
  await ready(owner.page);
  const successful = await state(owner.page);
  assertRows(successful, 'Target');
  assert(successful.currentDesign === 'digital-workspace', 'Settings provider did not refresh');
  assert(
    successful.artifact?.sourceSchemaVersion === 4 &&
      successful.artifact.datasets.notesPages[0]?.contentText === 'Pending Unicode 😀' &&
      successful.artifact.datasets.tasksItems.length === 2,
    'Independent pre-restore artifact',
  );
  assert(
    successful.artifactRowsSha256 !== successful.rowsSha256,
    'Original and target rowset fingerprints collided',
  );
  assert(
    await evaluate(owner.page, `document.body.innerText.includes('Target notebook')`),
    'Restored Notes not visible',
  );
  for (const design of ['modern-minimal', 'elegant-planner', 'digital-workspace']) {
    await evaluate(owner.page, `window.__phase6c2c1.selectDesign(${JSON.stringify(design)})`);
    await until(
      owner.page,
      `window.__phase6c2c1.state().then(s => s.currentDesign === ${JSON.stringify(design)})`,
      `${design} selection`,
    );
    assert(
      await evaluate(owner.page, `document.body.innerText.includes('Target notebook')`),
      `${design} restored Notes visibility`,
    );
  }
  await pause(3200);
  assertRows(await state(owner.page), 'Target');
  await owner.page.command('Page.reload', { ignoreCache: false });
  await ready(owner.page);
  assertRows(await state(owner.page), 'Target');
  await owner.page.command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  const waiter = await openTab();
  await until(
    waiter.page,
    `document.body?.innerText.includes('This tab is waiting to protect your data.')`,
    'waiting tab',
  );
  const waitingWorkers = await evaluate(waiter.page, 'window.__phase6c2c1Workers');
  assert(waitingWorkers === 0, 'Waiting tab opened SQLite worker');
  await fetch(`http://127.0.0.1:${cdpPort}/json/close/${owner.target.id}`);
  await ready(waiter.page);
  assertRows(await state(waiter.page), 'Target');
  await stopBrowser();
  await browser();
  owner = await openTab();
  await ready(owner.page);
  assertRows(await state(owner.page), 'Target');

  await evaluate(
    owner.page,
    `window.__phase6c2c1Hold='afterReceiptBeforeCommit';
    window.__phase6c2c1.restore(4,'Crash'); 'started'`,
  );
  const interrupted = await terminateAndReopen(owner.page, 'afterReceiptBeforeCommit');
  owner = interrupted.next;
  const rolledBack = await state(owner.page);
  assert(
    rolledBack.phase === 'ABORTED' &&
      rolledBack.setting === 'digital-workspace' &&
      rolledBack.rows.tasksItems[0]?.title === 'Target task',
    'Open transaction recovery',
  );
  assert(
    rolledBack.rowsSha256 === successful.rowsSha256,
    'Open transaction changed the original fingerprint',
  );

  await evaluate(
    owner.page,
    `window.__phase6c2c1Hold='afterCommitted';
    window.__phase6c2c1.restore(4,'Committed'); 'started'`,
  );
  const postCommit = await terminateAndReopen(owner.page, 'afterCommitted');
  owner = postCommit.next;
  const committedState = await state(owner.page);
  assertRows(committedState, 'Committed');
  assert(
    committedState.rowsSha256 !== successful.rowsSha256,
    'Committed replacement did not change the rowset fingerprint',
  );
  const crashMatrix = [];
  for (const point of [
    'beforePrepared',
    'afterPrepared',
    'afterSettings',
    'duringReplacement',
    'beforeReceipt',
    'afterReceiptBeforeCommit',
    'afterCommitted',
    'duringFinalization',
    'afterFinalized',
  ]) {
    await evaluate(owner.page, `window.__phase6c2c1.selectDesign('elegant-planner')`);
    await until(
      owner.page,
      `window.__phase6c2c1.state().then(s => s.setting === 'elegant-planner')`,
      `${point} prior setting`,
    );
    const before = await state(owner.page);
    const label = `Crash-${point}`;
    await evaluate(
      owner.page,
      `window.__phase6c2c1Hold=${JSON.stringify(point)};
       window.__phase6c2c1.restore(4,${JSON.stringify(label)}); 'started'`,
    );
    const interrupted = await terminateAndReopen(owner.page, point);
    owner = interrupted.next;
    const after = await state(owner.page);
    const committed = ['afterCommitted', 'duringFinalization', 'afterFinalized'].includes(point);
    const expectedPhase = committed
      ? 'FINALIZED'
      : point === 'beforePrepared'
        ? before.phase
        : 'ABORTED';
    const expectedSetting = committed ? 'digital-workspace' : 'elegant-planner';
    assert(after.phase === expectedPhase, `${point} recovery phase`);
    assert(after.setting === expectedSetting, `${point} Settings recovery`);
    if (committed) {
      assertRows(after, label);
      assert(after.rowsSha256 !== before.rowsSha256, `${point} target fingerprint`);
    } else {
      assert(after.rowsSha256 === before.rowsSha256, `${point} original fingerprint`);
    }
    assert(
      await evaluate(owner.page, `!!document.querySelector('[data-testid="new-notebook"]')`),
      `${point} startup gate did not open cleanly`,
    );
    crashMatrix.push({
      checkpoint: point,
      terminatedPid: interrupted.pid,
      beforeRowsSha256: before.rowsSha256,
      afterRowsSha256: after.rowsSha256,
      beforeSetting: before.setting,
      afterSetting: after.setting,
      recoveryPhase: after.phase,
    });
  }
  const repeatedRestore = [];
  for (let index = 0; index < 5; index++) {
    const label = `Repeat-${index}`;
    const before = await state(owner.page);
    const result = await evaluate(
      owner.page,
      `window.__phase6c2c1.restore(4,${JSON.stringify(label)})`,
    );
    await ready(owner.page);
    const after = await state(owner.page);
    assert(result.phase === 'FINALIZED', `${label} restore result`);
    assertRows(after, label);
    assert(after.rowsSha256 !== before.rowsSha256, `${label} replacement fingerprint`);
    const usage = await owner.page.command('Runtime.getHeapUsage');
    repeatedRestore.push({
      index,
      rowsSha256: after.rowsSha256,
      heapUsedBytes: usage.result?.usedSize ?? null,
      heapTotalBytes: usage.result?.totalSize ?? null,
    });
  }
  const heap = await owner.page.command('Runtime.getHeapUsage');
  console.log(
    JSON.stringify({
      result: 'PASS',
      source3Restore: restored.phase,
      source4Restart: 'FINALIZED',
      preRestoreArtifactBytes: (
        await evaluate(owner.page, 'window.__phase6c2c1.validateArtifact()')
      ).backupBytes,
      waitingWorkers,
      openTransactionTerminatedPid: interrupted.pid,
      postCommitTerminatedPid: postCommit.pid,
      designs: 3,
      crashMatrix,
      repeatedRestore,
      finalHeapUsedBytes: heap.result?.usedSize ?? null,
      finalHeapTotalBytes: heap.result?.totalSize ?? null,
      fingerprints: {
        original: successful.artifactRowsSha256,
        source3Target: successful.rowsSha256,
        interruptedOutcome: rolledBack.rowsSha256,
        source4Target: committedState.rowsSha256,
      },
    }),
  );
} finally {
  await stopBrowser().catch(() => undefined);
  if (server.exitCode === null) {
    server.kill();
    await Promise.race([new Promise((done) => server.once('exit', done)), pause(3000)]);
  }
  const absoluteProfile = realpathSync(profile);
  const tempRoot = realpathSync(tmpdir());
  if (
    !absoluteProfile.startsWith(tempRoot + sep) ||
    !basename(absoluteProfile).startsWith('planora-phase6c2c1-')
  )
    throw new Error('Refusing to delete an unexpected profile path');
  rmSync(absoluteProfile, { recursive: true, force: true });
}
