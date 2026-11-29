import { spawn } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, sep } from 'node:path';
import WebSocket from 'ws';

const root = realpathSync('.');
const staleKind = process.argv[2] ?? 'settings';
if (!['settings', 'notes', 'calendar', 'tasks'].includes(staleKind))
  throw new Error('Unsupported synthetic stale-data case');
const profile = mkdtempSync(join(tmpdir(), 'planora-phase6c2c2a-'));
const downloads = join(profile, 'downloads');
mkdirSync(downloads);
const webPort = 47337;
const cdpPort = 9377;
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
const assert = (value, label) => {
  if (!value) throw new Error(label);
};

async function waitFor(url) {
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
async function startBrowser() {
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
  await waitFor(`http://127.0.0.1:${cdpPort}/json/version`);
}
async function stopBrowser() {
  for (const socket of sockets) socket.close();
  const process = chrome;
  chrome = undefined;
  if (process?.exitCode === null) {
    process.kill();
    await Promise.race([new Promise((done) => process.once('exit', done)), pause(3000)]);
  }
  await pause(200);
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
    const request = pending.get(reply.id);
    if (request) {
      clearTimeout(request.timer);
      pending.delete(reply.id);
      request.resolve(reply);
    }
  });
  socket.on('close', () => {
    for (const request of pending.values()) request.reject(new Error('CDP closed'));
    pending.clear();
  });
  return {
    command(method, params = {}) {
      return new Promise((resolve, reject) => {
        const next = ++id;
        const timer = setTimeout(() => reject(new Error(`CDP timeout ${method}`)), 60_000);
        pending.set(next, { resolve, reject, timer });
        socket.send(JSON.stringify({ id: next, method, params }));
      });
    },
  };
}
async function evaluate(page, expression, userGesture = false) {
  const reply = await page.command('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture,
  });
  if (reply.error || reply.result?.exceptionDetails)
    throw new Error(JSON.stringify(reply.error ?? reply.result.exceptionDetails));
  return reply.result?.result?.value;
}
async function until(page, expression, label) {
  for (let i = 0; i < 120; i++) {
    const value = await evaluate(page, expression);
    if (value) return value;
    await pause(100);
  }
  throw new Error(`Timed out ${label}`);
}
async function openTab() {
  const target = await (
    await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: 'PUT' })
  ).json();
  const page = await connect(target.webSocketDebuggerUrl);
  await page.command('Runtime.enable');
  await page.command('Page.enable');
  await page.command('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__handoffWorkers=0; const BaseWorker=window.Worker;
      window.Worker=class extends BaseWorker { constructor(...args) {
        window.__handoffWorkers++; super(...args);
      }};`,
  });
  await page.command('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: downloads,
  });
  await page.command('Page.navigate', { url: `${base}/phase6c2c2a-probe` });
  return { target, page };
}
async function ready(page) {
  await until(
    page,
    `!!window.__phase6c2c2a && !!window.__phase6c2c1 &&
      !!document.querySelector('[data-testid="new-notebook"]')`,
    'handoff probe and Notes',
  );
}
async function click(page, id) {
  assert(
    await evaluate(
      page,
      `(() => { const node=document.querySelector('[data-testid="${id}"]');
        if (!node) return false; node.click(); return true; })()`,
      true,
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
  await until(page, `!!document.querySelector('[data-testid="note-create-input"]')`, 'create form');
  await input(page, 'note-create-input', title);
  await click(page, 'note-create-save');
  await until(
    page,
    `document.body.innerText.includes(${JSON.stringify(title)}) &&
      !document.querySelector('[data-testid="note-create-input"]')`,
    `create ${kind}`,
  );
}
async function choose(page, path) {
  const rootNode = await page.command('DOM.getDocument');
  const found = await page.command('DOM.querySelector', {
    nodeId: rootNode.result.root.nodeId,
    selector: '[data-testid="handoff-file"]',
  });
  assert(found.result.nodeId, 'Missing file input');
  const result = await page.command('DOM.setFileInputFiles', {
    nodeId: found.result.nodeId,
    files: [path],
  });
  if (result.error) throw new Error(JSON.stringify(result.error));
}
async function selectedResult(page) {
  return evaluate(
    page,
    `window.__phase6c2c2a.verifySelected().then(
      receipt=>({ok:true,receipt}), error=>({ok:false,error:String(error)}))`,
  );
}
async function downloadedFile(excluded = []) {
  for (let i = 0; i < 120; i++) {
    const files = readdirSync(downloads).filter(
      (name) => name.startsWith('planora-before-restore') && name.endsWith('.json'),
    );
    if (files.length) {
      for (const name of files) {
        const path = join(downloads, name);
        if (!excluded.includes(path) && statSync(path).size > 0) return path;
      }
    }
    await pause(100);
  }
  throw new Error(
    `Browser did not produce a downloaded file: ${readdirSync(downloads).join(', ')}`,
  );
}

try {
  await waitFor(base);
  await startBrowser();
  let owner = await openTab();
  await ready(owner.page);
  await evaluate(owner.page, 'window.__phase6c2c1.seed()');
  await owner.page.command('Page.reload', { ignoreCache: true });
  await ready(owner.page);
  await createNote(owner.page, 'notebook', 'Handoff notebook');
  await click(owner.page, 'open-notebook');
  await createNote(owner.page, 'section', 'Handoff section');
  await click(owner.page, 'open-section');
  await createNote(owner.page, 'page', 'Handoff page');
  await click(owner.page, 'open-page');
  await click(owner.page, 'open-editor');
  await until(owner.page, `!!document.querySelector('[data-testid="note-text"]')`, 'editor');
  await input(owner.page, 'note-text', 'Pending handoff Unicode 😀');
  await owner.page.command('Network.enable');
  await owner.page.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await evaluate(owner.page, 'window.__phase6c2c2a.begin()');
  await click(owner.page, 'handoff-download');
  const saved = await downloadedFile();
  const savedBytes = readFileSync(saved);
  const savedPayload = JSON.parse(savedBytes.toString('utf8'));
  assert(
    savedPayload.datasets.notesPages[0]?.contentText === 'Pending handoff Unicode 😀',
    'Pending Notes edit missing from delivered file',
  );
  assert(savedPayload.sourceSchemaVersion === 4, 'Physical schema version missing');
  // A valid but different canonical file must fail exact-byte matching.
  const wrong = { ...savedPayload, createdAtUtcMs: savedPayload.createdAtUtcMs + 1 };
  delete wrong.digest;
  const payload = JSON.stringify(wrong);
  const payloadHex = createHash('sha256').update(payload).digest('hex');
  const wrongPath = join(downloads, 'wrong.json');
  writeFileSync(
    wrongPath,
    `${payload.slice(0, -1)},"digest":{"algorithm":"SHA-256","hex":"${payloadHex}"}}`,
  );
  await choose(owner.page, wrongPath);
  const wrongResult = await selectedResult(owner.page);
  assert(!wrongResult.ok && wrongResult.error.includes('does not match'), 'Wrong file accepted');

  const altered = Buffer.from(savedBytes);
  altered[altered.length - 5] = altered[altered.length - 5] === 0x30 ? 0x31 : 0x30;
  const badDigestPath = join(downloads, 'bad-digest.json');
  writeFileSync(badDigestPath, altered);
  await choose(owner.page, badDigestPath);
  const digestResult = await selectedResult(owner.page);
  assert(!digestResult.ok && digestResult.error.includes('digest'), 'Bad digest accepted');

  const corruptPath = join(downloads, 'corrupt.json');
  writeFileSync(corruptPath, savedBytes.subarray(0, savedBytes.length - 1));
  await choose(owner.page, corruptPath);
  assert(!(await selectedResult(owner.page)).ok, 'Corrupt file accepted');

  const largePath = join(downloads, 'oversize.json');
  writeFileSync(largePath, Buffer.alloc(10_485_761));
  await choose(owner.page, largePath);
  const largeResult = await selectedResult(owner.page);
  assert(!largeResult.ok && largeResult.error.includes('size limit'), 'Oversized file accepted');
  await choose(owner.page, saved);
  const verified = await selectedResult(owner.page);
  assert(verified.ok, `Correct file failed after rejected files: ${verified.error}`);
  assert(
    verified.receipt.backupBytes === savedBytes.length &&
      verified.receipt.exportFileSha256 === verified.receipt.verifiedReadbackSha256,
    'Readback identity mismatch',
  );
  assert(
    (await evaluate(owner.page, 'window.__phase6c2c2a.recheck()')).exportId ===
      verified.receipt.exportId,
    'Immediate snapshot recheck failed',
  );

  if (staleKind === 'settings')
    await evaluate(owner.page, `window.__phase6c2c1.selectDesign('digital-workspace')`);
  else if (staleKind === 'notes') {
    await input(owner.page, 'note-text', 'Changed after verified handoff 😀');
    await pause(1800);
    await until(
      owner.page,
      `document.querySelector('[data-testid="note-save-status"]')?.innerText === 'Saved'`,
      'changed Notes autosave',
    );
  } else await evaluate(owner.page, `window.__phase6c2c2a.mutate(${JSON.stringify(staleKind)})`);
  const staleRejected = await evaluate(
    owner.page,
    `window.__phase6c2c2a.recheck().then(()=>false,e=>String(e).includes('changed'))`,
  );
  assert(staleRejected, `${staleKind} change did not invalidate receipt`);

  await owner.page.command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await owner.page.command('Page.reload', { ignoreCache: false });
  await ready(owner.page);
  assert(
    await evaluate(
      owner.page,
      `window.__phase6c2c2a.recheck().then(()=>false,e=>String(e).includes('No handoff session'))`,
    ),
    'Reload retained a handoff session',
  );
  const waiter = await openTab();
  await until(
    waiter.page,
    `document.body?.innerText.includes('This tab is waiting to protect your data.')`,
    'waiting tab',
  );
  const waitingWorkers = await evaluate(waiter.page, 'window.__handoffWorkers');
  assert(waitingWorkers === 0, 'Waiting tab opened SQLite worker');
  await fetch(`http://127.0.0.1:${cdpPort}/json/close/${owner.target.id}`);
  await ready(waiter.page);
  assert(
    await evaluate(
      waiter.page,
      `window.__phase6c2c2a.recheck().then(()=>false,e=>String(e).includes('No handoff session'))`,
    ),
    'Ownership handoff retained receipt',
  );
  owner = waiter;
  await stopBrowser();
  await startBrowser();
  owner = await openTab();
  await ready(owner.page);
  assert(
    await evaluate(
      owner.page,
      `window.__phase6c2c2a.recheck().then(()=>false,e=>String(e).includes('No handoff session'))`,
    ),
    'Restart retained receipt',
  );
  assert(existsSync(saved), 'Downloaded copy disappeared from disposable destination');
  console.log(
    JSON.stringify({
      result: 'PASS',
      browserDownloadBytes: savedBytes.length,
      sourceSchemaVersion: savedPayload.sourceSchemaVersion,
      fileSha256: createHash('sha256').update(savedBytes).digest('hex'),
      verifiedReadbackSha256: verified.receipt.verifiedReadbackSha256,
      pendingNotesIncluded: true,
      wrongFileRejected: true,
      digestRejected: true,
      corruptRejected: true,
      oversizedRejected: true,
      staleKind,
      staleRejected,
      waitingWorkers,
      offline: true,
      reload: true,
      restart: true,
      twoTabHandoff: true,
    }),
  );
} finally {
  await stopBrowser().catch(() => undefined);
  if (server.exitCode === null) {
    server.kill();
    await Promise.race([new Promise((done) => server.once('exit', done)), pause(3000)]);
  }
  const absolute = realpathSync(profile);
  const temporary = realpathSync(tmpdir());
  if (
    !absolute.startsWith(temporary + sep) ||
    !basename(absolute).startsWith('planora-phase6c2c2a-')
  )
    throw new Error('Refusing to remove unexpected browser profile');
  rmSync(absolute, { recursive: true, force: true });
}
