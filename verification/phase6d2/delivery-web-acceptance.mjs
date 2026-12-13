import { spawn, execFileSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import {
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
import { join, sep } from 'node:path';
import ts from 'typescript';
import WebSocket from 'ws';

const root = realpathSync('.');
const profile = mkdtempSync(join(tmpdir(), 'planora-phase6d2-'));
const normal = join(profile, 'normal-downloads');
const controlled = join(profile, 'controlled-downloads');
mkdirSync(normal);
mkdirSync(controlled);
mkdirSync(join(profile, 'Default'));
writeFileSync(
  join(profile, 'Default', 'Preferences'),
  JSON.stringify({ download: { default_directory: normal, prompt_for_download: false } }),
);
const cdpPort = 9482;
const webPort = 47482;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const nearLimit = fiveMiBFixture();
const server = createServer((request, response) => {
  if (request.url === '/fixture.json') {
    response.setHeader('Content-Type', 'application/json');
    response.end(nearLimit);
    return;
  }
  response.setHeader('Content-Type', 'text/html');
  response.end('<!doctype html><input type="file" id="saved-file">');
}).listen(webPort, '127.0.0.1');
let chrome;
let socket;

function bundle(source) {
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return `(() => { const exports = {}; const require = () => ({ RESTORE_PREVIEW_MAX_BYTES: 10485760 }); ${compiled}; window.backupAdapter = exports; })()`;
}

function fixture(createdAtUtcMs) {
  const payload = {
    format: 'planora-backup',
    formatVersion: 1,
    sourceSchemaVersion: 4,
    createdAtUtcMs,
    datasets: {
      calendarAppointments: [],
      notesNotebooks: [],
      notesSections: [],
      notesPages: [],
      tasksItems: [],
    },
    settings: { designPreference: { present: false, value: null } },
    counts: {
      calendarAppointments: 0,
      notesNotebooks: 0,
      notesSections: 0,
      notesPages: 0,
      tasksItems: 0,
    },
  };
  return Buffer.from(
    JSON.stringify({
      ...payload,
      digest: {
        algorithm: 'SHA-256',
        hex: createHash('sha256').update(JSON.stringify(payload)).digest('hex'),
      },
    }),
  );
}

function fiveMiBFixture() {
  const book = '00000000-0000-4000-8000-000000000001';
  const section = '00000000-0000-4000-8000-000000000002';
  const pages = Array.from({ length: 6 }, (_, index) => ({
    id: `00000000-0000-4000-8000-${String(index + 3).padStart(12, '0')}`,
    sectionId: section,
    title: `Synthetic page ${index + 1}`,
    contentText: '',
    position: String(index),
    createdAtUtcMs: '1',
    modifiedAtUtcMs: '1',
    revision: '1',
    deletedAtUtcMs: null,
  }));
  const payload = {
    format: 'planora-backup',
    formatVersion: 1,
    sourceSchemaVersion: 4,
    createdAtUtcMs: 1,
    datasets: {
      calendarAppointments: [],
      notesNotebooks: [
        {
          id: book,
          title: 'Synthetic notebook',
          position: '0',
          createdAtUtcMs: '1',
          modifiedAtUtcMs: '1',
          revision: '1',
          deletedAtUtcMs: null,
        },
      ],
      notesSections: [
        {
          id: section,
          notebookId: book,
          title: 'Synthetic section',
          position: '0',
          createdAtUtcMs: '1',
          modifiedAtUtcMs: '1',
          revision: '1',
          deletedAtUtcMs: null,
        },
      ],
      notesPages: pages,
      tasksItems: [],
    },
    settings: { designPreference: { present: false, value: null } },
    counts: {
      calendarAppointments: 0,
      notesNotebooks: 1,
      notesSections: 1,
      notesPages: 6,
      tasksItems: 0,
    },
  };
  let remaining = 5 * 1024 * 1024 - Buffer.byteLength(JSON.stringify(payload)) - 106;
  for (const page of pages) {
    const length = Math.min(remaining, 900_000);
    page.contentText = 'x'.repeat(length);
    remaining -= length;
  }
  if (remaining !== 0) throw new Error('Could not construct exact 5 MiB fixture');
  const text = JSON.stringify(payload);
  const digest = createHash('sha256').update(text).digest('hex');
  const bytes = Buffer.from(
    `${text.slice(0, -1)},"digest":{"algorithm":"SHA-256","hex":"${digest}"}}`,
  );
  if (bytes.length !== 5 * 1024 * 1024) throw new Error('Wrong 5 MiB fixture size');
  return bytes;
}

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

async function connect(url) {
  socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  let nextId = 0;
  const pending = new Map();
  const events = [];
  socket.on('message', (raw) => {
    const reply = JSON.parse(raw);
    if (process.env.PLANORA_CDP_DEBUG) console.error('CDP', reply.id, reply.method, reply.error);
    if (reply.method?.includes('download') || reply.method?.includes('Download'))
      events.push({ method: reply.method, params: reply.params });
    const request = pending.get(reply.id);
    if (request) {
      clearTimeout(request.timer);
      pending.delete(reply.id);
      request.resolve(reply);
    }
  });
  socket.on('close', (code) => console.error('CDP closed', code, chrome?.exitCode));
  return {
    events,
    command(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = ++nextId;
        const timer = setTimeout(() => reject(new Error(`CDP timeout ${method}`)), 30_000);
        pending.set(id, { resolve, reject, timer });
        socket.send(JSON.stringify({ id, method, params }));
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

async function request(page, bytes) {
  const encoded = bytes.toString('base64');
  return evaluate(
    page,
    `window.backupAdapter.requestWebBackupDownload(Uint8Array.from(atob('${encoded}'), c => c.charCodeAt(0)))`,
    true,
  );
}

async function completed(page, count) {
  for (let i = 0; i < 150; i++) {
    if (
      page.events.filter(
        (event) =>
          ['Page.downloadProgress', 'Browser.downloadProgress'].includes(event.method) &&
          event.params?.state === 'completed',
      ).length >= count
    )
      return;
    await pause(100);
  }
  throw new Error(`Only ${count - 1} downloads completed`);
}

function files(directory) {
  return readdirSync(directory).filter((name) => name.endsWith('.json'));
}

function assertFile(path, bytes) {
  const actual = readFileSync(path);
  if (actual.length !== bytes.length || !actual.equals(bytes))
    throw new Error(`Saved bytes differ: ${path}`);
  return createHash('sha256').update(actual).digest('hex');
}

async function selectAndRead(page, path, expected) {
  const document = await page.command('DOM.getDocument');
  const input = await page.command('DOM.querySelector', {
    nodeId: document.result.root.nodeId,
    selector: '#saved-file',
  });
  await page.command('DOM.setFileInputFiles', {
    nodeId: input.result.nodeId,
    files: [path],
  });
  const selected = await evaluate(
    page,
    `window.backupAdapter.readSelectedWebBackup(document.querySelector('#saved-file').files[0]).then(b => Array.from(b))`,
  );
  if (!Buffer.from(selected).equals(expected)) throw new Error('Reselected file differs');
}

const result = {};
try {
  await waitFor(`http://127.0.0.1:${webPort}`);
  chrome = spawn(
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${profile}`,
      `--download-default-directory=${normal}`,
      'about:blank',
    ],
    { cwd: root, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true },
  );
  if (process.env.PLANORA_CDP_DEBUG)
    chrome.stderr.on('data', (data) => console.error('Chrome', String(data).slice(0, 500)));
  await waitFor(`http://127.0.0.1:${cdpPort}/json/version`);
  const target = await (
    await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: 'PUT' })
  ).json();
  if (process.env.PLANORA_CDP_DEBUG) console.error('Target', target.type, target.id);
  const page = await connect(target.webSocketDebuggerUrl);
  await page.command('Runtime.enable');
  await page.command('Page.enable');
  await page.command('DOM.enable');
  await page.command('Page.navigate', { url: `http://127.0.0.1:${webPort}/` });
  for (let i = 0; i < 100; i++) {
    if (await evaluate(page, `!!document.querySelector('#saved-file')`)) break;
    await pause(100);
  }
  const oldSource = execFileSync('git', ['show', 'HEAD:src/storage/web-backup-file.ts'], {
    cwd: root,
    encoding: 'utf8',
  });
  const newSource = readFileSync(join(root, 'src/storage/web-backup-file.ts'), 'utf8');
  const first = fixture(1);
  const changed = fixture(2);

  await evaluate(page, bundle(oldSource));
  await page.command('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: controlled,
  });
  await request(page, first);
  await completed(page, 1);
  const oldNames = files(controlled);
  await request(page, changed);
  await completed(page, 2);
  result.oldControlled = {
    filesAfterFirst: oldNames,
    filesAfterSecond: files(controlled),
    previousFilePreserved: files(controlled).some((name) =>
      readFileSync(join(controlled, name)).equals(first),
    ),
  };

  await evaluate(page, bundle(newSource));
  await page.command('Browser.setDownloadBehavior', { behavior: 'default' });
  const attempts = [first, first, changed, changed];
  const requests = [];
  for (const [index, bytes] of attempts.entries()) {
    requests.push(await request(page, bytes));
    await completed(page, index + 3);
  }
  const normalNames = files(normal);
  result.newNormal = {
    requests,
    files: normalNames,
    allDistinct: new Set(requests.map((entry) => entry.filename)).size === attempts.length,
    allSaved: requests.every((entry) => normalNames.includes(entry.filename)),
    byteHashes: requests.map((entry, index) =>
      assertFile(join(normal, entry.filename), attempts[index]),
    ),
    sizes: requests.map((entry) => statSync(join(normal, entry.filename)).size),
  };
  await selectAndRead(page, join(normal, requests[0].filename), first);
  await selectAndRead(page, join(normal, requests[2].filename), changed);
  result.newNormal.savedFileReadback = true;
  if (!result.newNormal.allDistinct || !result.newNormal.allSaved)
    throw new Error('Fresh names did not preserve all browser files');

  await page.command('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: controlled,
  });
  const controlledRequest = await request(page, first);
  await completed(page, 7);
  result.newControlled = {
    filename: controlledRequest.filename,
    exists: files(controlled).includes(controlledRequest.filename),
    sha256: assertFile(join(controlled, controlledRequest.filename), first),
  };

  await page.command('Browser.setDownloadBehavior', { behavior: 'default' });
  await page.command('Network.enable');
  await page.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  const offline = await request(page, first);
  await completed(page, 8);
  result.offline = {
    filename: offline.filename,
    sha256: assertFile(join(normal, offline.filename), first),
  };
  await page.command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await page.command('Page.reload', { ignoreCache: true });
  for (let i = 0; i < 100; i++) {
    if (await evaluate(page, `!!document.querySelector('#saved-file')`)) break;
    await pause(100);
  }
  await evaluate(page, bundle(newSource));
  const reloaded = await request(page, first);
  await completed(page, 9);
  result.reload = {
    filename: reloaded.filename,
    sha256: assertFile(join(normal, reloaded.filename), first),
  };

  const otherTarget = await (
    await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: 'PUT' })
  ).json();
  const otherPage = await connect(otherTarget.webSocketDebuggerUrl);
  await otherPage.command('Runtime.enable');
  await otherPage.command('Page.enable');
  await otherPage.command('Page.navigate', { url: `http://127.0.0.1:${webPort}/` });
  for (let i = 0; i < 100; i++) {
    if (await evaluate(otherPage, `!!document.querySelector('#saved-file')`)) break;
    await pause(100);
  }
  await evaluate(otherPage, bundle(newSource));
  const otherTab = await request(otherPage, changed);
  await completed(otherPage, 1);
  result.secondTab = {
    filename: otherTab.filename,
    sha256: assertFile(join(normal, otherTab.filename), changed),
  };
  const allNew = [...requests, controlledRequest, offline, reloaded, otherTab];
  if (new Set(allNew.map((entry) => entry.filename)).size !== allNew.length)
    throw new Error('Duplicate name across browser lifecycle');

  await otherPage.command('Browser.setDownloadBehavior', { behavior: 'deny' });
  const beforeDenied = files(normal).length;
  const denied = await request(otherPage, changed);
  await pause(500);
  result.browserDenied = {
    adapterStatus: denied.status,
    fileCreated: files(normal).length !== beforeDenied,
  };
  if (result.browserDenied.fileCreated) throw new Error('Denied download created a file');

  const preserved = new Map(
    files(normal).map((name) => [
      name,
      createHash('sha256')
        .update(readFileSync(join(normal, name)))
        .digest('hex'),
    ]),
  );
  socket.close();
  chrome.kill();
  await Promise.race([new Promise((resolve) => chrome.once('exit', resolve)), pause(3000)]);
  await pause(300);
  chrome = spawn(
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${profile}`,
      `--download-default-directory=${normal}`,
      'about:blank',
    ],
    { cwd: root, stdio: 'ignore', windowsHide: true },
  );
  await waitFor(`http://127.0.0.1:${cdpPort}/json/version`);
  const restartedTarget = await (
    await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: 'PUT' })
  ).json();
  const restartedPage = await connect(restartedTarget.webSocketDebuggerUrl);
  await restartedPage.command('Runtime.enable');
  await restartedPage.command('Page.enable');
  await restartedPage.command('Page.navigate', { url: `http://127.0.0.1:${webPort}/` });
  for (let i = 0; i < 100; i++) {
    if (await evaluate(restartedPage, `!!document.querySelector('#saved-file')`)) break;
    await pause(100);
  }
  await evaluate(restartedPage, bundle(newSource));
  const restarted = await request(restartedPage, first);
  await completed(restartedPage, 1);
  result.restart = {
    filename: restarted.filename,
    sha256: assertFile(join(normal, restarted.filename), first),
    priorFileCount: preserved.size,
    priorFilesUnchanged: [...preserved].every(
      ([name, digest]) =>
        createHash('sha256')
          .update(readFileSync(join(normal, name)))
          .digest('hex') === digest,
    ),
  };
  if (!result.restart.priorFilesUnchanged) throw new Error('Restart changed a prior backup');

  await restartedPage.command('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: normal,
  });
  await evaluate(
    restartedPage,
    `fetch('/fixture.json').then(r => r.arrayBuffer()).then(b => { window.fiveBytes = new Uint8Array(b); return window.fiveBytes.length; })`,
  );
  const fiveStart = await evaluate(restartedPage, 'performance.memory?.usedJSHeapSize ?? null');
  const requestStart = performance.now();
  const fiveRequest = await evaluate(
    restartedPage,
    'window.backupAdapter.requestWebBackupDownload(window.fiveBytes)',
    true,
  );
  try {
    await completed(restartedPage, 2);
  } catch (error) {
    console.error('Five MiB download events', JSON.stringify(restartedPage.events));
    console.error('Five MiB files', JSON.stringify(files(normal)));
    throw error;
  }
  const requestDurationMs = Math.round(performance.now() - requestStart);
  const fivePath = join(normal, fiveRequest.filename);
  const fileSha256 = assertFile(fivePath, nearLimit);
  const document = await restartedPage.command('DOM.getDocument');
  const input = await restartedPage.command('DOM.querySelector', {
    nodeId: document.result.root.nodeId,
    selector: '#saved-file',
  });
  await restartedPage.command('DOM.setFileInputFiles', {
    nodeId: input.result.nodeId,
    files: [fivePath],
  });
  const readback = await evaluate(
    restartedPage,
    `(async () => { const started = performance.now(); const b = await window.backupAdapter.readSelectedWebBackup(document.querySelector('#saved-file').files[0]); const hex = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)), x => x.toString(16).padStart(2, '0')).join(''); return { bytes: b.length, sha256: hex, durationMs: performance.now() - started, heapAfter: performance.memory?.usedJSHeapSize ?? null }; })()`,
  );
  result.fiveMiB = {
    bytes: nearLimit.length,
    requestAndCompletionDurationMs: requestDurationMs,
    heapBefore: fiveStart,
    fileSha256,
    readback,
  };
  if (readback.sha256 !== fileSha256 || readback.bytes !== nearLimit.length)
    throw new Error('5 MiB saved-file readback mismatch');

  const simultaneous = await evaluate(
    restartedPage,
    `(() => { const b = Uint8Array.from(atob('${first.toString('base64')}'), c => c.charCodeAt(0)); return [window.backupAdapter.requestWebBackupDownload(b), window.backupAdapter.requestWebBackupDownload(b)]; })()`,
    true,
  );
  await completed(restartedPage, 4);
  result.sameGesture = {
    names: simultaneous.map((entry) => entry.filename),
    bothSaved: simultaneous.every((entry) => files(normal).includes(entry.filename)),
    hashes: simultaneous.map((entry) => assertFile(join(normal, entry.filename), first)),
  };
  if (!result.sameGesture.bothSaved || result.sameGesture.names[0] === result.sameGesture.names[1])
    throw new Error('Same-gesture downloads did not preserve distinct files');

  console.log(JSON.stringify(result, null, 2));
} finally {
  socket?.close();
  if (chrome?.exitCode === null) {
    chrome.kill();
    await Promise.race([new Promise((resolve) => chrome.once('exit', resolve)), pause(3000)]);
  }
  server.close();
  const tempRoot = realpathSync(tmpdir());
  const target = realpathSync(profile);
  if (
    target.startsWith(tempRoot + sep) &&
    target.split(sep).at(-1)?.startsWith('planora-phase6d2-')
  )
    rmSync(target, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
