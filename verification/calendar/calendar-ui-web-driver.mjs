// Actual Expo Web Calendar UI acceptance in a disposable Chrome profile.
import { spawn } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import WebSocket from 'ws';

const root = resolve(import.meta.dirname, '../..');
const screenshots = join(root, 'docs', process.argv[2] ?? 'phase2b2c-screenshots');
const profile = mkdtempSync(join(tmpdir(), 'planora-calendar-ui-'));
const webPort = 47194;
const cdpPort = 9260;
const base = `http://127.0.0.1:${webPort}`;
const env = { ...process.env, PLANORA_WEB_PORT: String(webPort) };
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const server = spawn(process.execPath, ['verification/calendar/serve-expo-dist.mjs'], {
  cwd: root,
  env,
  stdio: 'ignore',
  windowsHide: true,
});
let chrome;
let sockets = [];

async function waitFor(endpoint) {
  for (let i = 0; i < 120; i += 1) {
    try {
      if ((await fetch(endpoint)).ok) return;
    } catch {
      /* startup */
    }
    await pause(100);
  }
  throw new Error(`Unavailable ${endpoint}`);
}

async function connect(endpoint) {
  const socket = new WebSocket(endpoint);
  sockets.push(socket);
  await new Promise((done, fail) => {
    socket.once('open', done);
    socket.once('error', fail);
  });
  let id = 0;
  const pending = new Map();
  socket.on('message', (raw) => {
    const event = JSON.parse(raw);
    if (pending.has(event.id)) {
      pending.get(event.id)(event);
      pending.delete(event.id);
    }
  });
  return {
    command(method, params = {}) {
      return new Promise((done) => {
        const next = ++id;
        pending.set(next, done);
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
  for (let i = 0; i < 100; i += 1) {
    const result = await evaluate(page, expression);
    if (result) return result;
    await pause(200);
  }
  throw new Error(
    `Timed out: ${label}; body=${String(await evaluate(page, 'document.body?.innerText')).slice(0, 800)}`,
  );
}

async function click(page, testId) {
  const found = await evaluate(
    page,
    `(() => { const node = document.querySelector('[data-testid="${testId}"]'); if (!node) return false; node.click(); return true; })()`,
  );
  if (!found) throw new Error(`Missing ${testId}`);
}

async function input(page, testId, value) {
  const changed = await evaluate(
    page,
    `(() => { const node = document.querySelector('[data-testid="${testId}"]'); if (!node) return false; const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(node, ${JSON.stringify(value)}); node.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`,
  );
  if (!changed) throw new Error(`Missing input ${testId}`);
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
    { cwd: root, env, stdio: 'ignore', windowsHide: true },
  );
  await waitFor(`http://127.0.0.1:${cdpPort}/json/version`);
}

async function openTab() {
  const target = await (
    await fetch(`http://127.0.0.1:${cdpPort}/json/new?about:blank`, { method: 'PUT' })
  ).json();
  const page = await connect(target.webSocketDebuggerUrl);
  await page.command('Runtime.enable');
  await page.command('Page.enable');
  await page.command('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__planoraWorkers=0; const OriginalWorker=window.Worker; window.Worker=class extends OriginalWorker { constructor(...args) { window.__planoraWorkers++; super(...args); } };`,
  });
  await page.command('Page.navigate', { url: base });
  return { target, page };
}

async function closeTab(target) {
  await fetch(`http://127.0.0.1:${cdpPort}/json/close/${target.id}`);
}

async function stopBrowser() {
  sockets.forEach((socket) => socket.close());
  sockets = [];
  const process = chrome;
  chrome = undefined;
  if (process && process.exitCode === null) {
    process.kill();
    await new Promise((done) => process.once('exit', done));
  }
  await pause(250);
}

async function calendar(page) {
  await until(page, `!!document.querySelector('[data-testid="nav-calendar"]')`, 'app ready');
  await click(page, 'nav-calendar');
  await until(
    page,
    `!!document.querySelector('[data-testid="calendar-filter-all"]') && !document.querySelector('[data-testid="calendar-loading"]')`,
    'calendar loaded',
  );
  const error = await evaluate(
    page,
    `document.querySelector('[data-testid="calendar-load-error"]')?.textContent ?? null`,
  );
  if (error) throw new Error(`Calendar load: ${error}`);
}

async function create(page, title, profileKey = 'work') {
  await click(page, 'day-14');
  const previousCount = await evaluate(
    page,
    `document.querySelectorAll('[data-testid^="appointment-row-"]').length`,
  );
  await click(page, 'new-appointment');
  await until(page, `!!document.querySelector('[data-testid="appointment-title"]')`, 'form open');
  await input(page, 'appointment-title', title);
  await click(page, `appointment-profile-${profileKey}`);
  await click(page, 'appointment-save');
  await until(
    page,
    `!document.querySelector('[data-testid="appointment-title"]') && document.querySelectorAll('[data-testid^="appointment-row-"]').length > ${previousCount} && document.body.innerText.includes(${JSON.stringify(title)})`,
    'created appointment',
  );
  const error = await evaluate(
    page,
    `document.querySelector('[role="alert"]')?.textContent ?? null`,
  );
  if (error) throw new Error(`Create: ${error}`);
}

async function switchDesign(page, design) {
  await click(page, 'nav-settings');
  await until(page, `!!document.querySelector('[data-testid="design-${design}"]')`, 'settings');
  await click(page, `design-${design}`);
  await pause(150);
  await calendar(page);
}

async function inspectCalendarLayout(page, design, width, phase) {
  const layout = await evaluate(
    page,
    `(() => {
      const header = document.querySelector('[data-testid="calendar-weekday-header"]');
      const heading = document.querySelector('[data-testid="calendar-page-heading"]');
      const nav = document.querySelector('[data-testid="nav-calendar"]');
      let scroll = heading?.parentElement;
      while (scroll && !['auto', 'scroll'].includes(getComputedStyle(scroll).overflowY)) scroll = scroll.parentElement;
      const viewport = scroll?.getBoundingClientRect();
      const h = header?.getBoundingClientRect();
      const p = heading?.getBoundingClientRect();
      const n = nav?.getBoundingClientRect();
      const columns = Array.from(header?.children ?? []);
      const cells = Array.from(header?.nextElementSibling?.children ?? []).slice(0, 7);
      const alignment = columns.map((column, index) => {
        const a = column.getBoundingClientRect();
        const b = cells[index]?.getBoundingClientRect();
        return b ? Math.max(Math.abs(a.left - b.left), Math.abs(a.width - b.width)) : Infinity;
      });
      const overlaps = (a, b) => a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      return {
        headingTop: p?.top, viewportTop: viewport?.top, viewportBottom: viewport?.bottom,
        headerTop: h?.top, headerBottom: h?.bottom,
        navHeadingOverlap: overlaps(n, p), navHeaderOverlap: overlaps(n, h),
        labels: columns.map(node => node.textContent?.trim()),
        alignment, scrollWidth: document.documentElement.scrollWidth,
        scrollTop: scroll?.scrollTop ?? null,
      };
    })()`,
  );
  if (
    layout.labels.length !== 7 ||
    layout.labels.some((label) => !label) ||
    layout.alignment.some((delta) => delta > 1.5) ||
    layout.headingTop < layout.viewportTop - 1 ||
    layout.headerTop < layout.viewportTop - 1 ||
    layout.headerBottom > layout.viewportBottom + 1 ||
    layout.navHeadingOverlap ||
    layout.navHeaderOverlap ||
    layout.scrollWidth > width + 2
  )
    throw new Error(`Calendar layout ${design} ${width} ${phase}: ${JSON.stringify(layout)}`);
  return layout;
}

async function appointmentSnapshot(page) {
  const rowId = await evaluate(
    page,
    `document.querySelector('[aria-label="Open Synthetic UI work"]')?.getAttribute('data-testid')`,
  );
  if (!rowId) throw new Error('Missing unchanged appointment');
  await click(page, rowId);
  await until(
    page,
    `!!document.querySelector('[data-testid="appointment-detail"]')`,
    'record details',
  );
  return evaluate(page, `document.querySelector('[data-testid="appointment-detail"]')?.innerText`);
}

async function responsive(page, design) {
  for (const width of [360, 390, 768, 1440]) {
    await page.command('Emulation.setDeviceMetricsOverride', {
      width,
      height: 844,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await pause(150);
    const geometry = await evaluate(
      page,
      `(() => { const header=document.querySelector('[data-testid="calendar-weekday-header"]'); const nav=document.querySelector('[data-testid="nav-calendar"]'); const h=header?.getBoundingClientRect(); const n=nav?.getBoundingClientRect(); return { width: innerWidth, scrollWidth: document.documentElement.scrollWidth, nav: !!nav, navHeight:n?.height, navBottom:n?.bottom, weekdayTop:h?.top, weekdayBottom:h?.bottom, weekdayHeight:h?.height, weekdayColumns:header ? Array.from(header.children).map(c=>({x:c.getBoundingClientRect().x,w:c.getBoundingClientRect().width,text:c.textContent})) : [], row: !!document.querySelector('[data-testid^="appointment-row-"]'), filterHeight: document.querySelector('[data-testid="calendar-filter-all"]')?.getBoundingClientRect().height, dayHeight: document.querySelector('[data-testid="day-14"]')?.getBoundingClientRect().height }; })()`,
    );
    if (
      !geometry.nav ||
      geometry.navHeight < 44 ||
      !geometry.row ||
      geometry.scrollWidth > width + 2 ||
      geometry.filterHeight < 40 ||
      geometry.dayHeight < 32
    )
      throw new Error(`Responsive ${design} ${width}: ${JSON.stringify(geometry)}`);
    const initialLayout = await inspectCalendarLayout(page, design, width, 'initial');
    const screenshot = await page.command('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    });
    writeFileSync(
      join(screenshots, `${design}-${width}.png`),
      Buffer.from(screenshot.result.data, 'base64'),
    );
    await click(page, 'new-appointment');
    await until(
      page,
      `!!document.querySelector('[data-testid="appointment-save"]')`,
      'responsive form',
    );
    const form = await evaluate(
      page,
      `(() => { const save = document.querySelector('[data-testid="appointment-save"]'); save.scrollIntoView({block:'nearest'}); const input = document.querySelector('[data-testid="appointment-title"]'); const fields = Array.from(save.parentElement.parentElement.querySelectorAll('input, textarea')); return { scrollWidth:document.documentElement.scrollWidth, inputHeight:input.getBoundingClientRect().height, inputLabel:input.getAttribute('aria-label'), fieldsLabeled:fields.length >= 6 && fields.every(field => !!field.getAttribute('aria-label')), fieldsTall:fields.every(field => field.getBoundingClientRect().height >= 40), saveRole:save.getAttribute('role'), saveHeight:save.getBoundingClientRect().height, saveBottom:save.getBoundingClientRect().bottom }; })()`,
    );
    if (
      form.scrollWidth > width + 2 ||
      form.inputHeight < 40 ||
      form.inputLabel !== 'Appointment title' ||
      !form.fieldsLabeled ||
      !form.fieldsTall ||
      form.saveRole !== 'button' ||
      form.saveHeight < 40 ||
      form.saveBottom > 905
    )
      throw new Error(`Responsive form ${design} ${width}: ${JSON.stringify(form)}`);
    const formShot = await page.command('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    });
    writeFileSync(
      join(screenshots, `${design}-${width}-form.png`),
      Buffer.from(formShot.result.data, 'base64'),
    );
    await click(page, 'appointment-cancel');
    await pause(50);
    const restoredLayout = await inspectCalendarLayout(page, design, width, 'after cancel');
    const afterCancel = await evaluate(
      page,
      `(() => { const h=document.querySelector('[data-testid="calendar-weekday-header"]')?.getBoundingClientRect(); const n=document.querySelector('[data-testid="nav-calendar"]')?.getBoundingClientRect(); return {weekdayTop:h?.top, weekdayBottom:h?.bottom, navBottom:n?.bottom}; })()`,
    );
    const afterShot = await page.command('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    });
    writeFileSync(
      join(screenshots, `${design}-${width}-after-cancel.png`),
      Buffer.from(afterShot.result.data, 'base64'),
    );
    console.log(
      `Responsive ${design} ${width}: PASS ${JSON.stringify({ initial: geometry, initialLayout, afterCancel, restoredLayout })}`,
    );
  }
}

try {
  mkdirSync(screenshots, { recursive: true });
  await waitFor(base);
  await startBrowser();
  let first = await openTab();
  await calendar(first.page);
  await create(first.page, 'Synthetic UI work');
  console.log('Create: PASS');
  await click(first.page, 'month-today');
  await click(first.page, 'new-appointment');
  await input(first.page, 'appointment-title', 'Synthetic today preview');
  await click(first.page, 'appointment-save');
  await until(
    first.page,
    `!document.querySelector('[data-testid="appointment-title"]') && document.body.innerText.includes('Synthetic today preview')`,
    'today appointment',
  );
  await click(first.page, 'nav-dashboard');
  await until(
    first.page,
    `document.body.innerText.includes('Synthetic today preview')`,
    'dashboard schedule',
  );
  await calendar(first.page);
  await click(first.page, 'day-14');
  await until(
    first.page,
    `document.body.innerText.includes('Synthetic UI work')`,
    'navigation persistence',
  );
  const originalRecord = await appointmentSnapshot(first.page);
  console.log('Navigation: PASS');
  for (const design of ['modern-minimal', 'elegant-planner', 'digital-workspace']) {
    await switchDesign(first.page, design);
    await click(first.page, 'nav-dashboard');
    await until(
      first.page,
      `document.body.innerText.includes('Synthetic today preview')`,
      'design dashboard schedule',
    );
    await calendar(first.page);
    await click(first.page, 'day-14');
    await until(
      first.page,
      `document.body.innerText.includes('Synthetic UI work')`,
      'design persistence',
    );
    await responsive(first.page, design);
    const unchangedRecord = await appointmentSnapshot(first.page);
    if (unchangedRecord !== originalRecord)
      throw new Error(`Responsive checks altered the appointment in ${design}`);
  }
  console.log('Appointment unchanged across layouts: PASS');
  await click(first.page, 'new-appointment');
  await input(first.page, 'appointment-title', ' ');
  await click(first.page, 'appointment-save');
  await until(
    first.page,
    `document.body.innerText.includes('Enter a title between')`,
    'invalid title feedback',
  );
  if (
    (await evaluate(
      first.page,
      `document.querySelector('[data-testid="appointment-title"]')?.value`,
    )) !== ' '
  )
    throw new Error('Invalid draft was discarded');
  await click(first.page, 'appointment-cancel');
  console.log('Invalid title and draft retention: PASS');
  const rowId = await evaluate(
    first.page,
    `document.querySelector('[data-testid^="appointment-row-"]')?.getAttribute('data-testid')`,
  );
  await click(first.page, rowId);
  await until(
    first.page,
    `!!document.querySelector('[data-testid="appointment-detail"]')`,
    'appointment detail',
  );
  await click(first.page, 'appointment-detail-edit');
  await input(first.page, 'appointment-title', 'Synthetic UI revised');
  await click(first.page, 'appointment-save');
  await until(
    first.page,
    `!document.querySelector('[data-testid="appointment-title"]') && document.body.innerText.includes('Synthetic UI revised')`,
    'appointment edit',
  );
  await click(first.page, 'calendar-filter-personal');
  await until(
    first.page,
    `!document.querySelector('[data-testid^="appointment-row-"]')`,
    'personal filter',
  );
  await click(first.page, 'calendar-filter-all');
  await until(first.page, `document.body.innerText.includes('Synthetic UI revised')`, 'all filter');
  console.log('Details, edit, and filters: PASS');
  await create(first.page, 'Synthetic UI personal', 'personal');
  const personalRow = await evaluate(
    first.page,
    `Array.from(document.querySelectorAll('[data-testid^="appointment-row-"]')).find(node=>node.textContent.includes('Synthetic UI personal'))?.getAttribute('data-testid')`,
  );
  await click(first.page, personalRow);
  await until(
    first.page,
    `!!document.querySelector('[data-testid="appointment-detail"]')`,
    'personal detail',
  );
  await click(first.page, 'appointment-detail-delete');
  await click(first.page, 'appointment-detail-delete');
  await until(
    first.page,
    `!document.body.innerText.includes('Synthetic UI personal')`,
    'soft delete',
  );
  console.log('Soft delete: PASS');
  await click(first.page, 'new-appointment');
  await input(first.page, 'appointment-title', 'Synthetic DST gap');
  await input(first.page, 'appointment-date', '2026-03-29');
  await input(first.page, 'appointment-start', '02:30');
  await input(first.page, 'appointment-end-date', '2026-03-29');
  await input(first.page, 'appointment-end', '03:30');
  await click(first.page, 'appointment-save');
  await until(first.page, `document.body.innerText.includes('does not exist')`, 'DST gap feedback');
  if (
    (await evaluate(
      first.page,
      `document.querySelector('[data-testid="appointment-title"]')?.value`,
    )) !== 'Synthetic DST gap'
  )
    throw new Error('DST gap draft was discarded');
  await click(first.page, 'appointment-cancel');
  await click(first.page, 'new-appointment');
  await input(first.page, 'appointment-title', 'Synthetic DST overlap');
  await input(first.page, 'appointment-date', '2026-10-25');
  await input(first.page, 'appointment-start', '02:30');
  await input(first.page, 'appointment-end-date', '2026-10-25');
  await input(first.page, 'appointment-end', '03:30');
  await until(
    first.page,
    `!!document.querySelector('[data-testid="appointment-start-earlier"]')`,
    'DST overlap choices',
  );
  await click(first.page, 'appointment-save');
  await until(
    first.page,
    `document.querySelector('[role="alert"]')?.textContent?.includes('occurs twice')`,
    'DST overlap feedback',
  );
  await click(first.page, 'appointment-start-earlier');
  await click(first.page, 'appointment-save');
  await until(
    first.page,
    `!document.querySelector('[data-testid="appointment-title"]') && document.body.innerText.includes('Synthetic DST overlap')`,
    'DST overlap save',
  );
  await click(first.page, 'month-today');
  await click(first.page, 'day-14');
  await until(
    first.page,
    `document.body.innerText.includes('Synthetic UI revised')`,
    'return to original month',
  );
  console.log('DST gap, overlap, and draft retention: PASS');
  await first.page.command('Page.reload', { ignoreCache: true });
  await calendar(first.page);
  await click(first.page, 'day-14');
  await until(
    first.page,
    `document.body.innerText.includes('Synthetic UI revised')`,
    'reload persistence',
  );
  console.log('Reload: PASS');
  await stopBrowser();
  await startBrowser();
  first = await openTab();
  await calendar(first.page);
  await click(first.page, 'day-14');
  await until(
    first.page,
    `document.body.innerText.includes('Synthetic UI revised')`,
    'restart persistence',
  );
  console.log('Browser restart: PASS');

  const second = await openTab();
  await until(
    second.page,
    `document.body?.innerText?.includes('This tab is waiting to protect your data.')`,
    'waiting tab',
  );
  const workers = await evaluate(second.page, 'window.__planoraWorkers');
  if (workers !== 0) throw new Error(`Waiting tab created ${workers} workers`);
  console.log('Waiting tab workers: 0');
  await closeTab(first.target);
  await calendar(second.page);
  await create(second.page, 'Synthetic handoff personal', 'personal');
  console.log('Two-tab handoff write: PASS');
  await second.page.command('Network.enable');
  await second.page.command('Network.emulateNetworkConditions', {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await create(second.page, 'Synthetic offline work');
  console.log('Offline write: PASS');
  await second.page.command('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  await second.page.command('Page.reload', { ignoreCache: true });
  await calendar(second.page);
  await click(second.page, 'day-14');
  await until(
    second.page,
    `document.body.innerText.includes('Synthetic offline work')`,
    'offline write persistence',
  );
  console.log('Offline write readback: PASS');
  await stopBrowser();
} finally {
  await stopBrowser().catch(() => undefined);
  server.kill();
  const actual = realpathSync(profile);
  const allowed = realpathSync(tmpdir());
  if (!actual.startsWith(allowed + sep)) throw new Error('Unsafe browser cleanup path');
  rmSync(actual, { recursive: true, force: true });
}
