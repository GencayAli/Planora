import { spawn } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import {
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import WebSocket from 'ws';

const root = realpathSync('.');
const profile = mkdtempSync(join(tmpdir(), 'planora-phase6c2c2c-'));
const downloads = join(profile, 'downloads');
mkdirSync(downloads);
const webPort = 47341;
const cdpPort = 9381;
const base = `http://127.0.0.1:${webPort}`;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const server = spawn(process.execPath, ['verification/calendar/serve-expo-dist.mjs'], {
  cwd: root,
  env: { ...process.env, PLANORA_WEB_PORT: String(webPort) },
  stdio: 'ignore',
  windowsHide: true,
});
let chrome;
const sockets = [];

async function untilFetch(url) {
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* startup */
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
  for (const socket of sockets) socket.close();
  if (chrome?.exitCode === null) {
    const process = chrome;
    process.kill();
    await Promise.race([new Promise((resolve) => process.once('exit', resolve)), pause(3000)]);
  }
  chrome = undefined;
  await pause(200);
}
async function connect(url) {
  const socket = new WebSocket(url);
  sockets.push(socket);
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  let nextId = 0;
  const pending = new Map();
  const events = [];
  socket.on('message', (raw) => {
    const reply = JSON.parse(raw);
    if (reply.method && (reply.method.includes('download') || reply.method.includes('Download')))
      events.push({ method: reply.method, params: reply.params });
    const request = pending.get(reply.id);
    if (request) {
      clearTimeout(request.timer);
      pending.delete(reply.id);
      request.resolve(reply);
    }
  });
  socket.on('close', (code) => {
    console.error('CDP socket closed', code, 'chrome exit', chrome?.exitCode);
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.resolve({ error: 'CDP closed' });
    }
    pending.clear();
  });
  return {
    events,
    command(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = ++nextId;
        const timer = setTimeout(
          () => reject(new Error(`CDP timeout ${method}; chrome exit ${chrome?.exitCode}`)),
          120_000,
        );
        pending.set(id, { resolve, reject, timer });
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
  };
}
async function openTab() {
  const target = await (
    await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: 'PUT' })
  ).json();
  const page = await connect(target.webSocketDebuggerUrl);
  await page.command('Runtime.enable');
  await page.command('Page.enable');
  await page.command('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  await page.command('Page.navigate', { url: `${base}/phase6c2c2c-probe` });
  return { target, page };
}
async function evaluate(page, expression, userGesture = false, awaitPromise = true) {
  const reply = await page.command('Runtime.evaluate', {
    expression,
    awaitPromise,
    returnByValue: true,
    userGesture,
  });
  if (reply.error || reply.result?.exceptionDetails)
    throw new Error(JSON.stringify(reply.error ?? reply.result.exceptionDetails));
  return reply.result?.result?.value;
}
async function until(page, expression, label) {
  for (let i = 0; i < 150; i++) {
    const value = await evaluate(page, expression);
    if (value) return value;
    await pause(100);
  }
  throw new Error(`Timed out ${label}`);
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
async function downloaded(page, excluded = []) {
  for (let i = 0; i < 150; i++) {
    const completed = page.events.filter(
      (event) => event.method === 'Page.downloadProgress' && event.params?.state === 'completed',
    ).length;
    const name = readdirSync(downloads).find(
      (value) =>
        value.startsWith('planora-before-restore') &&
        value.endsWith('.json') &&
        !excluded.includes(value),
    );
    if (completed > excluded.length && name && statSync(join(downloads, name)).size > 0)
      return join(downloads, name);
    await pause(100);
  }
  throw new Error('No completed browser download');
}
const result = {};
try {
  await untilFetch(base);
  await startChrome();
  const { target: ownerTarget, page } = await openTab();
  await until(
    page,
    `!!window.__phase6c2c1 && !!document.querySelector('[data-testid="new-notebook"]')`,
    'probe',
  );
  await evaluate(page, `window.__phase6c2c1.seed()`);
  await evaluate(page, `window.__phase6c2c1.beginHandoff()`);
  await evaluate(page, `document.querySelector('[data-testid="bridge-download"]').click()`, true);
  const protection = await downloaded(page);
  result.protectionBytes = statSync(protection).size;
  result.protectionSha256 = createHash('sha256').update(readFileSync(protection)).digest('hex');
  await choose(page, '[data-testid="bridge-protection-file"]', protection);
  const receipt = await evaluate(page, `window.__phase6c2c1.verifyProtection()`);
  if (receipt.exportFileSha256 !== result.protectionSha256)
    throw new Error('Protection readback mismatch');
  result.receipt = receipt.verificationResult;
  const targetBytes = await evaluate(
    page,
    `window.__phase6c2c1.createTarget(3).then(bytes=>Array.from(bytes))`,
  );
  const targetPath = join(profile, 'target.json');
  writeFileSync(targetPath, Buffer.from(targetBytes));
  await choose(page, '[data-testid="bridge-target-file"]', targetPath);
  const cancelled = await evaluate(page, `window.__phase6c2c1.prepareConfirmation()`);
  if (cancelled.validity !== 'pending') throw new Error('Confirmation did not start pending');
  await evaluate(page, `window.__phase6c2c1.cancelConfirmation()`);
  result.cancelled = await evaluate(page, `window.__phase6c2c1.confirmationRecord().validity`);
  const expiring = await evaluate(page, `window.__phase6c2c1.prepareConfirmation()`);
  await evaluate(page, `window.__phase6c2c2cNow=${expiring.expiresAtMs}`);
  result.expired = await evaluate(page, `window.__phase6c2c1.confirmationRecord().validity`);
  await evaluate(page, `delete window.__phase6c2c2cNow`);
  await evaluate(page, `window.__phase6c2c1.prepareConfirmation()`);
  await evaluate(
    page,
    `window.__bridgeReview = window.__phase6c2c1.reviewConfirmation()`,
    false,
    false,
  );
  await until(page, `!!document.querySelector('[data-testid="bridge-confirm"]')`, 'disclosure');
  result.disclosure = await evaluate(page, `document.querySelector('[role="dialog"]').innerText`);
  await evaluate(page, `document.querySelector('[data-testid="bridge-confirm"]').click()`, true);
  await evaluate(page, `window.__bridgeReview`);
  result.confirmed = await evaluate(page, `window.__phase6c2c1.confirmationRecord().validity`);
  result.heapBefore = (await page.command('Runtime.getHeapUsage')).result?.usedSize;
  await page.command('Network.enable');
  await page.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await evaluate(page, `window.__phase6c2c1.executeBridge()`);
  result.heapAfter = (await page.command('Runtime.getHeapUsage')).result?.usedSize;
  await page.command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  const state = await evaluate(page, `window.__phase6c2c1.state()`);
  result.finalPhase = state.phase;
  result.finalSettings = state.setting;
  result.finalTask = state.rows.tasksItems[0]?.title;
  result.consumed = await evaluate(page, `window.__phase6c2c1.confirmationRecord().validity`);
  result.reuse = await evaluate(
    page,
    `window.__phase6c2c1.executeBridge().then(()=>false,()=>true)`,
  );
  await page.command('Page.reload', { ignoreCache: true });
  await pause(500);
  await until(
    page,
    `!!window.__phase6c2c1 && !!document.querySelector('[data-testid="bridge-download"]')`,
    'reload',
  );
  result.reloadLostConfirmation = await evaluate(
    page,
    `window.__phase6c2c1.confirmationRecord()===null`,
  );
  await page.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await evaluate(page, `window.__phase6c2c1.beginHandoff()`);
  await evaluate(page, `document.querySelector('[data-testid="bridge-download"]').click()`, true);
  try {
    for (let attempt = 0; attempt < 150; attempt++) {
      if (
        page.events.filter(
          (event) =>
            event.method === 'Page.downloadProgress' && event.params?.state === 'completed',
        ).length >= 2
      )
        break;
      await pause(100);
    }
    const secondHash = createHash('sha256').update(readFileSync(protection)).digest('hex');
    result.secondOfflineOverwroteControlledFile = secondHash !== result.protectionSha256;
    await choose(page, '[data-testid="bridge-protection-file"]', protection);
    const secondReceipt = await evaluate(page, `window.__phase6c2c1.verifyProtection()`);
    result.secondOfflineDownloadCompleted =
      secondReceipt.verificationResult === 'exact-file-verified';
    result.secondOfflineReadbackSha256 = secondReceipt.verifiedReadbackSha256;
  } catch (error) {
    result.secondOfflineDownloadCompleted = false;
    result.secondOfflineDownloadError = String(error);
  }
  result.downloadFilesAfterSecond = readdirSync(downloads).map((name) => ({
    name,
    bytes: statSync(join(downloads, name)).size,
  }));
  result.originalFileShaAfterSecond = createHash('sha256')
    .update(readFileSync(protection))
    .digest('hex');
  result.completedDownloadEvents = page.events.filter(
    (event) => event.method === 'Page.downloadProgress' && event.params?.state === 'completed',
  ).length;
  await page.command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  const waiting = await openTab();
  result.secondTabWaiting = await until(
    waiting.page,
    `document.body.innerText.includes('another tab')`,
    'waiting tab',
  );
  result.secondTabHadProbeBeforeHandoff = await evaluate(waiting.page, `!!window.__phase6c2c1`);
  await page.command('Target.closeTarget', { targetId: ownerTarget.id });
  await until(waiting.page, `!!window.__phase6c2c1`, 'ownership handoff');
  result.handoffLostConfirmation = await evaluate(
    waiting.page,
    `window.__phase6c2c1.confirmationRecord()===null`,
  );
  await stopChrome();
  await startChrome();
  const restarted = await openTab();
  await until(restarted.page, `!!window.__phase6c2c1`, 'browser restart');
  result.restartLostConfirmation = await evaluate(
    restarted.page,
    `window.__phase6c2c1.confirmationRecord()===null`,
  );
  result.restartPhase = (await evaluate(restarted.page, `window.__phase6c2c1.state()`)).phase;
  await evaluate(restarted.page, `window.__phase6c2c1.beginHandoff()`);
  await evaluate(
    restarted.page,
    `document.querySelector('[data-testid="bridge-download"]').click()`,
    true,
  );
  const third = await downloaded(restarted.page);
  await choose(restarted.page, '[data-testid="bridge-protection-file"]', third);
  await evaluate(restarted.page, `window.__phase6c2c1.verifyProtection()`);
  const crashTarget = await evaluate(
    restarted.page,
    `window.__phase6c2c1.createTarget(4,'Crash').then(bytes=>Array.from(bytes))`,
  );
  writeFileSync(targetPath, Buffer.from(crashTarget));
  await choose(restarted.page, '[data-testid="bridge-target-file"]', targetPath);
  await evaluate(restarted.page, `window.__phase6c2c1.prepareConfirmation()`);
  await evaluate(
    restarted.page,
    `window.__crashReview=window.__phase6c2c1.reviewConfirmation()`,
    false,
    false,
  );
  await until(
    restarted.page,
    `!!document.querySelector('[data-testid="bridge-confirm"]')`,
    'crash disclosure',
  );
  await evaluate(
    restarted.page,
    `document.querySelector('[data-testid="bridge-confirm"]').click()`,
    true,
  );
  await evaluate(restarted.page, `window.__crashReview`);
  await evaluate(restarted.page, `window.__phase6c2c1Hold='afterPrepared'`);
  await evaluate(
    restarted.page,
    `window.__crashExecution=window.__phase6c2c1.executeBridge()`,
    false,
    false,
  );
  await until(
    restarted.page,
    `window.__phase6c2c1Reached==='afterPrepared'`,
    'durable PREPARED checkpoint',
  );
  result.afterPreparedKilledPid = chrome.pid;
  await stopChrome();
  await startChrome();
  const recovered = await openTab();
  await until(recovered.page, `!!window.__phase6c2c1`, 'post-crash recovery');
  const recoveredState = await evaluate(recovered.page, `window.__phase6c2c1.state()`);
  result.afterPreparedRecoveryPhase = recoveredState.phase;
  result.afterPreparedSettings = recoveredState.setting;
  result.afterPreparedTask = recoveredState.rows.tasksItems[0]?.title;
  await evaluate(recovered.page, `window.__phase6c2c1.beginHandoff()`);
  await evaluate(
    recovered.page,
    `document.querySelector('[data-testid="bridge-download"]').click()`,
    true,
  );
  const nearProtection = await downloaded(recovered.page);
  await choose(recovered.page, '[data-testid="bridge-protection-file"]', nearProtection);
  await evaluate(recovered.page, `window.__phase6c2c1.verifyProtection()`);
  const nearBaseBytes = await evaluate(
    recovered.page,
    `window.__phase6c2c1.createTarget(4,'Near').then(bytes=>Array.from(bytes))`,
  );
  const nearSource = JSON.parse(Buffer.from(nearBaseBytes).toString('utf8'));
  const { digest: ignoredDigest, ...nearPayload } = nearSource;
  const taskBase = nearPayload.datasets.tasksItems[0];
  nearPayload.datasets.tasksItems = Array.from({ length: 10 }, (_, index) => ({
    ...taskBase,
    id: `near-task-${index}`,
    title: `Near task ${index}`,
    description: 'x'.repeat(990_000),
    sortOrder: String(index),
  }));
  nearPayload.counts.tasksItems = 10;
  const nearPayloadText = JSON.stringify(nearPayload);
  const nearDigest = createHash('sha256').update(nearPayloadText).digest('hex');
  const nearBytes = Buffer.from(
    JSON.stringify({
      ...nearPayload,
      digest: { algorithm: 'SHA-256', hex: nearDigest },
    }),
  );
  result.nearTargetBytes = nearBytes.length;
  if (nearBytes.length > 10_485_760 || nearBytes.length < 9_500_000)
    throw new Error(`Near-limit fixture outside requested range: ${nearBytes.length}`);
  const nearPath = join(profile, 'near-target.json');
  writeFileSync(nearPath, nearBytes);
  await choose(recovered.page, '[data-testid="bridge-target-file"]', nearPath);
  result.nearHeapBeforeValidation = (
    await recovered.page.command('Runtime.getHeapUsage')
  ).result?.usedSize;
  await evaluate(recovered.page, `window.__phase6c2c1.prepareConfirmation()`);
  result.nearHeapAfterValidation = (
    await recovered.page.command('Runtime.getHeapUsage')
  ).result?.usedSize;
  await evaluate(
    recovered.page,
    `window.__nearReview=window.__phase6c2c1.reviewConfirmation()`,
    false,
    false,
  );
  await until(
    recovered.page,
    `!!document.querySelector('[data-testid="bridge-confirm"]')`,
    'near-limit disclosure',
  );
  await evaluate(
    recovered.page,
    `document.querySelector('[data-testid="bridge-confirm"]').click()`,
    true,
  );
  await evaluate(recovered.page, `window.__nearReview`);
  await evaluate(recovered.page, `window.__phase6c2c1.executeBridge()`);
  result.nearHeapAfterRestore = (
    await recovered.page.command('Runtime.getHeapUsage')
  ).result?.usedSize;
  const nearState = await evaluate(recovered.page, `window.__phase6c2c1.state()`);
  result.nearPhase = nearState.phase;
  result.nearTaskCount = nearState.rows.tasksItems.length;
  try {
    await evaluate(recovered.page, `window.__phase6c2c1.beginHandoff()`);
    result.nearCurrentExportPass = true;
  } catch (error) {
    result.nearCurrentExportPass = false;
    result.nearCurrentExportError = String(error);
  }
  await evaluate(
    recovered.page,
    `document.querySelector('[data-testid="bridge-download"]').click()`,
    true,
  );
  for (let attempt = 0; attempt < 150; attempt++) {
    if (
      recovered.page.events.filter(
        (event) => event.method === 'Page.downloadProgress' && event.params?.state === 'completed',
      ).length >= 2
    )
      break;
    await pause(100);
  }
  await choose(recovered.page, '[data-testid="bridge-protection-file"]', nearProtection);
  await evaluate(recovered.page, `window.__phase6c2c1.verifyProtection()`);
  const postPayload = structuredClone(nearPayload);
  postPayload.datasets.tasksItems[0].title = 'PostCommit task';
  const postDigest = createHash('sha256').update(JSON.stringify(postPayload)).digest('hex');
  const postPath = join(profile, 'post-target.json');
  writeFileSync(
    postPath,
    Buffer.from(
      JSON.stringify({
        ...postPayload,
        digest: { algorithm: 'SHA-256', hex: postDigest },
      }),
    ),
  );
  await choose(recovered.page, '[data-testid="bridge-target-file"]', postPath);
  await evaluate(recovered.page, `window.__phase6c2c1.prepareConfirmation()`);
  await evaluate(
    recovered.page,
    `window.__postReview=window.__phase6c2c1.reviewConfirmation()`,
    false,
    false,
  );
  await until(
    recovered.page,
    `!!document.querySelector('[data-testid="bridge-confirm"]')`,
    'post-commit disclosure',
  );
  await evaluate(
    recovered.page,
    `document.querySelector('[data-testid="bridge-confirm"]').click()`,
    true,
  );
  await evaluate(recovered.page, `window.__postReview`);
  await evaluate(recovered.page, `window.__phase6c2c1Hold='afterCommitted'`);
  await evaluate(
    recovered.page,
    `window.__postExecution=window.__phase6c2c1.executeBridge()`,
    false,
    false,
  );
  await until(
    recovered.page,
    `window.__phase6c2c1Reached==='afterCommitted'`,
    'durable COMMITTED checkpoint',
  );
  result.afterCommittedKilledPid = chrome.pid;
  await stopChrome();
  await startChrome();
  const postRecovered = await openTab();
  await until(postRecovered.page, `!!window.__phase6c2c1`, 'post-COMMITTED recovery');
  const postState = await evaluate(postRecovered.page, `window.__phase6c2c1.state()`);
  result.afterCommittedRecoveryPhase = postState.phase;
  result.afterCommittedTask = postState.rows.tasksItems[0]?.title;
  result.afterCommittedTaskCount = postState.rows.tasksItems.length;
  if (
    result.finalPhase !== 'FINALIZED' ||
    result.finalSettings !== 'digital-workspace' ||
    result.finalTask !== 'Target task' ||
    result.confirmed !== 'confirmed' ||
    result.cancelled !== 'invalid' ||
    result.expired !== 'invalid' ||
    result.consumed !== 'consumed' ||
    !result.reuse ||
    !result.reloadLostConfirmation ||
    !result.secondTabWaiting ||
    result.secondTabHadProbeBeforeHandoff ||
    !result.secondOfflineDownloadCompleted ||
    result.completedDownloadEvents !== 2 ||
    !result.handoffLostConfirmation ||
    !result.restartLostConfirmation ||
    result.restartPhase !== 'FINALIZED' ||
    result.afterPreparedRecoveryPhase !== 'ABORTED' ||
    result.afterPreparedSettings !== 'digital-workspace' ||
    result.afterPreparedTask !== 'Target task' ||
    result.nearPhase !== 'FINALIZED' ||
    result.nearTaskCount !== 10 ||
    !result.nearCurrentExportPass ||
    result.afterCommittedRecoveryPhase !== 'FINALIZED' ||
    result.afterCommittedTask !== 'PostCommit task' ||
    result.afterCommittedTaskCount !== 10
  )
    throw new Error(`Unexpected bridge result ${JSON.stringify(result)}`);
  console.log(JSON.stringify(result));
} finally {
  await stopChrome();
  if (server.exitCode === null) server.kill();
  const actual = realpathSync(profile);
  if (!actual.startsWith(realpathSync(tmpdir()) + sep)) throw new Error('Unsafe profile cleanup');
  rmSync(actual, { recursive: true, force: true });
}
