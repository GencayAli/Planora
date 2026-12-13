// Automated evidence only. Never substitutes for a person's save/reselect acceptance.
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
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import WebSocket from 'ws';

const root = realpathSync('.');
const profile = mkdtempSync(join(tmpdir(), 'planora-phase6d3-auto-'));
const downloads = join(profile, 'downloads');
mkdirSync(downloads);
const webPort = 47663;
const cdpPort = 9463;
const base = `http://127.0.0.1:${webPort}`;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const assert = (value, label) => {
  if (!value) throw new Error(label);
};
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
    const response = JSON.parse(raw);
    if (pending.has(response.id)) {
      pending.get(response.id)(response);
      pending.delete(response.id);
    }
  });
  return {
    command(method, params = {}) {
      return new Promise((resolve) => {
        const next = ++id;
        const timer = setTimeout(() => {
          pending.delete(next);
          resolve({ error: `Timed out ${method}` });
        }, 10000);
        pending.set(next, (response) => {
          clearTimeout(timer);
          resolve(response);
        });
        socket.send(JSON.stringify({ id: next, method, params }));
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
  if (reply.error) throw new Error(String(reply.error));
  if (reply.result?.exceptionDetails)
    throw new Error(JSON.stringify(reply.result.exceptionDetails));
  return reply.result?.result?.value;
}
async function until(page, expression, label) {
  for (let i = 0; i < 160; i++) {
    const value = await evaluate(page, expression);
    if (value) return value;
    await pause(100);
  }
  throw new Error(
    `Timed out ${label}: ${await evaluate(page, "document.querySelector('[data-testid=backup-status]')?.innerText")}`,
  );
}
async function openTab(waitReady = true) {
  console.log('Creating tab target');
  const target = await (
    await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: 'PUT' })
  ).json();
  console.log('Connecting tab WebSocket');
  const page = await connect(target.webSocketDebuggerUrl);
  console.log('Enabling runtime');
  await page.command('Runtime.enable');
  await page.command('Page.enable');
  console.log('Configuring downloads');
  const behavior = await page.command('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: downloads,
  });
  if (behavior.error) throw new Error(JSON.stringify(behavior.error));
  console.log('Navigating');
  const navigation = await page.command('Page.navigate', { url: `${base}/phase6d3-verify` });
  if (navigation.error) throw new Error(JSON.stringify(navigation.error));
  console.log('Waiting for idle');
  if (waitReady)
    await until(
      page,
      "document.querySelector('[data-testid=backup-status]')?.dataset.phase==='idle'",
      'backup UI idle',
    );
  return { target, page };
}
async function click(page, id) {
  assert(
    await evaluate(
      page,
      `(() => { const element=document.querySelector('[data-testid=${id}]'); if(!element) return false; element.click(); return true; })()`,
    ),
    `Missing ${id}`,
  );
}
async function choose(page, selector, file) {
  const document = await page.command('DOM.getDocument');
  const node = await page.command('DOM.querySelector', {
    nodeId: document.result.root.nodeId,
    selector,
  });
  assert(node.result.nodeId, `Missing ${selector}`);
  const reply = await page.command('DOM.setFileInputFiles', {
    nodeId: node.result.nodeId,
    files: [file],
  });
  assert(!reply.error, `Cannot select ${file}`);
}
async function phase(page, expected) {
  await until(
    page,
    `document.querySelector('[data-testid=backup-status]')?.dataset.phase==='${expected}'`,
    expected,
  );
}
function files() {
  return readdirSync(downloads).filter((name) => name.endsWith('.json'));
}
async function downloaded(count) {
  for (let i = 0; i < 120; i++) {
    if (files().length >= count) return files();
    await pause(100);
  }
  throw new Error(`Expected ${count} downloaded files, found ${files().length}`);
}
async function assertScrollAccess(page, width, height) {
  await page.command('Page.bringToFront');
  const metrics = await page.command('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  assert(!metrics.error, `Cannot set ${width}x${height} viewport`);
  const media = await page.command('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  assert(!media.error, 'Cannot set reduced-motion preference');
  await pause(100);
  const initial = await evaluate(
    page,
    `(() => {
    const result = document.querySelector('[data-testid=backup-result]');
    result.blur();
    result.focus();
    result.scrollIntoView({block:'start'});
    return {
      focused: document.activeElement === result,
      focusOutline: getComputedStyle(result).outlineStyle,
      focusSelector: result.matches(':focus'),
      named: Boolean(result.getAttribute('aria-label')) && result.getAttribute('role') === 'region',
      live: document.querySelector('[data-testid=backup-status]').getAttribute('aria-live'),
      reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
      overflow: getComputedStyle(document.body).overflowY,
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth + 1,
      resultRight: result.getBoundingClientRect().right,
      viewport: innerWidth,
    };
  })()`,
  );
  assert(
    initial.focused &&
      initial.focusSelector &&
      initial.focusOutline !== 'none' &&
      initial.named &&
      initial.live === 'polite',
    'Visible focus or announcement semantics lost',
  );
  assert(initial.reduced, 'Reduced-motion preference missing');
  assert(initial.overflow === 'auto', `Page scrolling disabled: ${initial.overflow}`);
  assert(
    !initial.horizontalOverflow && initial.resultRight <= initial.viewport + 1,
    'Metadata clipped horizontally',
  );
  const bottom = await evaluate(
    page,
    `(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    const result = document.querySelector('[data-testid=backup-result]');
    return {y: window.scrollY, bottom: result.getBoundingClientRect().bottom, viewport: innerHeight};
  })()`,
  );
  assert(bottom.y > 0 && bottom.bottom <= bottom.viewport + 1, 'Metadata bottom unreachable');
  const wheel = await page.command('Input.dispatchMouseEvent', {
    type: 'mouseWheel',
    x: Math.floor(width / 2),
    y: Math.floor(height / 2),
    deltaX: 0,
    deltaY: -1200,
  });
  assert(!wheel.error, 'Wheel input unavailable');
  await pause(300);
  const moved = await evaluate(page, 'window.scrollY');
  assert(moved < bottom.y, `Wheel could not scroll upward at ${width}x${height}`);
  for (let i = 0; i < 5; i++) {
    await page.command('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x: Math.floor(width / 2),
      y: Math.floor(height / 2),
      deltaX: 0,
      deltaY: -1200,
    });
  }
  await pause(300);
  const top = await evaluate(
    page,
    `(() => ({
    y: window.scrollY,
    headerTop: document.querySelector('header').getBoundingClientRect().top,
    controlTop: document.querySelector('[data-testid=backup-create]').getBoundingClientRect().top,
    focused: document.activeElement?.dataset.testid === 'backup-result',
  }))()`,
  );
  assert(
    top.y <= 1 && top.headerTop >= -1 && top.controlTop >= 0,
    'Header or controls unreachable',
  );
  assert(top.focused, 'Scrolling lost result focus');
}

try {
  console.log('Starting isolated static server');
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
  await waitFor(`${base}/phase6d3-verify`);
  console.log('Starting disposable Chrome');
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
    { cwd: root, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true },
  );
  chrome.stderr.on('data', (chunk) => console.log(`Chrome: ${String(chunk).slice(0, 300)}`));
  chrome.on('exit', (code) => console.log(`Chrome exited: ${code}`));
  await waitFor(`http://127.0.0.1:${cdpPort}/json/version`);
  console.log('Opening verification tab');
  const firstTab = await openTab();
  const { page } = firstTab;
  console.log('Preparing synthetic task');
  await click(page, 'backup-sample');
  await until(
    page,
    "document.querySelector('[data-testid=backup-sample-status]')?.innerText.includes('Synthetic task added')",
    'synthetic seed',
  );
  await click(page, 'backup-create');
  console.log('Generating backup');
  await phase(page, 'generated');
  await click(page, 'backup-download');
  console.log('Requesting first download');
  await phase(page, 'download-requested');
  const firstName = (await downloaded(1))[0];
  const first = join(downloads, firstName);
  const original = readFileSync(first);
  const originalHash = createHash('sha256').update(original).digest('hex');
  await choose(page, '[data-testid="backup-verify-file"]', first);
  console.log('Verifying saved file');
  await phase(page, 'verified');
  assert(
    await evaluate(
      page,
      "document.querySelector('[data-testid=backup-result]')?.innerText.includes('Tasks: 1')",
    ),
    'Counts missing synthetic task',
  );
  await evaluate(
    page,
    "window.__oldCreateObjectURL=URL.createObjectURL; URL.createObjectURL=()=>{throw new Error('synthetic initiation failure')}",
  );
  await click(page, 'backup-download');
  await phase(page, 'download-failed');
  await evaluate(
    page,
    'URL.createObjectURL=window.__oldCreateObjectURL; delete window.__oldCreateObjectURL',
  );
  await click(page, 'backup-download');
  await phase(page, 'download-requested');
  const names = await downloaded(2);
  assert(new Set(names).size === 2, 'Repeated download name collision');
  for (const name of names)
    assert(
      createHash('sha256')
        .update(readFileSync(join(downloads, name)))
        .digest('hex') === originalHash,
      'Earlier file changed',
    );
  await page.command('Browser.setDownloadBehavior', { behavior: 'deny' });
  await click(page, 'backup-download');
  await phase(page, 'download-requested');
  await pause(300);
  assert(files().length === 2, 'Denied download created a file');
  await page.command('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: downloads,
  });
  const wrong = join(profile, 'wrong.json');
  const modified = Buffer.from(original);
  modified[modified.length - 1] ^= 1;
  writeFileSync(wrong, modified);
  await choose(page, '[data-testid="backup-verify-file"]', wrong);
  await phase(page, 'verification-failed');
  for (const [label, content] of [
    ['truncated', original.subarray(0, original.length - 1)],
    ['invalid-json', Buffer.from('{')],
  ]) {
    const path = join(profile, `${label}.json`);
    writeFileSync(path, content);
    await choose(page, '[data-testid="backup-verify-file"]', path);
    await phase(page, 'verification-failed');
  }
  const parsed = JSON.parse(original);
  const unsupportedPayload = { ...parsed };
  delete unsupportedPayload.digest;
  unsupportedPayload.formatVersion = 2;
  const unsupported = join(profile, 'unsupported.json');
  writeFileSync(
    unsupported,
    JSON.stringify({
      ...unsupportedPayload,
      digest: {
        algorithm: 'SHA-256',
        hex: createHash('sha256').update(JSON.stringify(unsupportedPayload)).digest('hex'),
      },
    }),
  );
  await choose(page, '[data-testid="backup-inspect-file"]', unsupported);
  await phase(page, 'verification-failed');
  await click(page, 'backup-verify');
  await phase(page, 'awaiting-selection');
  await click(page, 'backup-cancel');
  await phase(page, 'selection-cancelled');
  await choose(page, '[data-testid="backup-inspect-file"]', first);
  await phase(page, 'inspected');
  for (const id of ['elegant-planner', 'digital-workspace', 'modern-minimal']) {
    await click(page, `design-${id}`);
    await until(
      page,
      `document.querySelector('[data-testid=design-${id}]')?.getAttribute('aria-pressed')==='true'`,
      id,
    );
    for (const [width, height] of [
      [360, 640],
      [1280, 800],
    ]) {
      await assertScrollAccess(page, width, height);
    }
  }
  await page.command('Network.enable');
  await page.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await click(page, 'backup-create');
  await phase(page, 'generated');
  await click(page, 'backup-download');
  await phase(page, 'download-requested');
  const offlineNames = await downloaded(3);
  const offlineFile = join(
    downloads,
    offlineNames.find((name) => !names.includes(name)),
  );
  await choose(page, '[data-testid="backup-verify-file"]', offlineFile);
  await phase(page, 'verified');
  await page.command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  await page.command('Page.reload', { ignoreCache: false });
  await phase(page, 'idle');
  const second = await openTab(false);
  await fetch(`http://127.0.0.1:${cdpPort}/json/close/${firstTab.target.id}`);
  await phase(second.page, 'idle');
  assert(
    await evaluate(
      second.page,
      "document.querySelector('[data-testid=backup-status]')?.dataset.phase==='idle'",
    ),
    'Second tab did not load',
  );
  await click(second.page, 'backup-exact');
  await until(
    second.page,
    "document.querySelector('[data-testid=backup-sample-status]')?.innerText.includes('5,242,880')",
    'exact fixture',
  );
  await click(second.page, 'backup-create');
  await phase(second.page, 'generated');
  await click(second.page, 'backup-download');
  const exactNames = await downloaded(4);
  const exactFile = join(
    downloads,
    exactNames.find((name) => !offlineNames.includes(name)),
  );
  assert(readFileSync(exactFile).length === 5_242_880, 'Exact boundary download length');
  await choose(second.page, '[data-testid="backup-verify-file"]', exactFile);
  await phase(second.page, 'verified');
  await click(second.page, 'backup-plus-one');
  await until(
    second.page,
    "document.querySelector('[data-testid=backup-sample-status]')?.innerText.includes('5,242,881')",
    'plus one fixture',
  );
  await click(second.page, 'backup-create');
  await phase(second.page, 'size-exceeded');
  assert(
    await evaluate(
      second.page,
      "document.querySelector('[data-testid=backup-download]')?.disabled",
    ),
    'Oversized generation left download enabled',
  );
  const oversized = join(profile, 'oversized.json');
  writeFileSync(oversized, Buffer.concat([readFileSync(exactFile), Buffer.from('x')]));
  await choose(second.page, '[data-testid="backup-inspect-file"]', oversized);
  await phase(second.page, 'size-exceeded');
  chrome.kill();
  await new Promise((resolve) => chrome.once('exit', resolve));
  await pause(500);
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
  const restarted = await openTab();
  await click(restarted.page, 'backup-create');
  await phase(restarted.page, 'size-exceeded');
  await evaluate(
    restarted.page,
    `(() => {
    const node=document.querySelector('select');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(node,'de');
    node.dispatchEvent(new Event('change',{bubbles:true}));
  })()`,
  );
  await until(
    restarted.page,
    "document.querySelector('h1')?.innerText.includes('Backup-Prüfung')",
    'German UI',
  );
  assert(
    await evaluate(
      restarted.page,
      "document.querySelector('[data-testid=backup-status]')?.innerText.includes('Dieses Backup überschreitet')",
    ),
    'German size message missing',
  );
  const sensitive = join(profile, 'synthetic-sensitive-looking.json');
  writeFileSync(sensitive, 'Planora Test private-looking note');
  await choose(restarted.page, '[data-testid="backup-inspect-file"]', sensitive);
  await phase(restarted.page, 'verification-failed');
  assert(
    await evaluate(
      restarted.page,
      "document.querySelector('[data-testid=backup-status]')?.innerText.includes('Die ausgewählte Datei ist kein')",
    ),
    'German invalid-file message missing',
  );
  assert(
    !(await evaluate(
      restarted.page,
      "document.body.innerText.includes('Planora Test') || document.body.innerText.includes('Unexpected token')",
    )),
    'Raw file content leaked',
  );
  await choose(restarted.page, '[data-testid="backup-inspect-file"]', first);
  await phase(restarted.page, 'inspected');
  await until(
    restarted.page,
    "document.activeElement?.dataset.testid==='backup-result'",
    'inspection detail focus',
  );
  const metadata = await evaluate(
    restarted.page,
    "document.querySelector('[data-testid=backup-result]')?.innerText",
  );
  for (const expected of [
    firstName,
    'Dateiname',
    'Erstellt',
    'Formatversion',
    'Quellschema-Version',
    'Datensatzanzahl',
    'Integrität',
    'Kalendertermine',
    'SHA-256',
  ])
    assert(metadata.includes(expected), `Inspection metadata missing ${expected}`);
  assert(
    await evaluate(
      restarted.page,
      "document.querySelector('[data-testid=backup-result]')?.dataset.kind==='existing'",
    ),
    'Inspection confused with generated backup',
  );
  await evaluate(
    restarted.page,
    `(() => {
    const node=document.querySelector('select');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(node,'tr');
    node.dispatchEvent(new Event('change',{bubbles:true}));
  })()`,
  );
  await until(
    restarted.page,
    "document.querySelector('h1')?.innerText.includes('Yedek doğrulama')",
    'Turkish UI',
  );
  await choose(restarted.page, '[data-testid="backup-inspect-file"]', sensitive);
  await phase(restarted.page, 'verification-failed');
  assert(
    await evaluate(
      restarted.page,
      "document.querySelector('[data-testid=backup-status]')?.innerText.includes('Seçilen dosya sağlam')",
    ),
    'Turkish invalid-file message missing',
  );
  assert(
    !(await evaluate(restarted.page, "document.body.innerText.includes('Planora Test')")),
    'Raw file content leaked in Turkish',
  );
  console.log(
    JSON.stringify(
      {
        result: 'PASS',
        generatedBytes: original.length,
        firstName,
        repeatedNames: names,
        exactSha256: originalHash,
        verified: true,
        wrongFileRejected: true,
        truncatedInvalidAndUnsupportedRejected: true,
        observableDownloadInitiationFailure: true,
        deniedDownloadRemainedUnverified: true,
        pickerCancellation: true,
        inspected: true,
        themes: 3,
        offlineGenerationAndReadback: true,
        reload: true,
        secondTab: true,
        exactFiveMiBDownloadAndReadback: true,
        plusOneExportAndInspectionRejected: true,
        restart: true,
        localizedGermanAndTurkishErrors: true,
        malformedContentRedacted: true,
        inspectionMetadataFocused: true,
        scrollAccessAt100Percent: 'three themes, narrow and desktop viewports',
        humanAcceptance: 'not assessed by automation',
      },
      null,
      2,
    ),
  );
} finally {
  sockets.forEach((socket) => socket.close());
  chrome?.kill();
  server?.kill();
  await pause(400);
  const resolved = realpathSync(profile);
  const temp = realpathSync(tmpdir());
  if (resolved.startsWith(temp + sep)) rmSync(resolved, { recursive: true, force: true });
}
