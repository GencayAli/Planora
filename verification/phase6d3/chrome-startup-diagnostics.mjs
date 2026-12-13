// Bounded A/B/C startup comparison. Disposable profiles, no Job memory limit.
import { spawn, execFile } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import WebSocket from 'ws';
import prettier from 'prettier';

const root = resolve(import.meta.dirname, '../..');
const output = join(root, 'verification/phase6d3/chrome-startup-diagnostics.json');
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const helperPath = join(root, '.tooling/phase6d3-job/JobProof.dll');
const webBuild = join(root, 'verification/phase6d3/.web-build');
const sleep = (ms) => new Promise((resolveWait) => setTimeout(resolveWait, ms));
const execFileAsync = promisify(execFile);
const stamp = () => ({ utc: new Date().toISOString(), monotonicMs: +performance.now().toFixed(2) });
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
const report = {
  phase: '6D-3.2B.2A',
  purpose: 'three-way disposable Chrome startup comparison; no memory cap or pressure',
  chromePath,
  attempts: [],
  errors: [],
};

async function unusedPort() {
  const listener = createServer();
  await new Promise((resolveListen, rejectListen) => {
    listener.once('error', rejectListen);
    listener.listen(0, '127.0.0.1', resolveListen);
  });
  const port = listener.address().port;
  await new Promise((resolveClose) => listener.close(resolveClose));
  return port;
}
function flags(profile, port) {
  return [
    '--headless=new',
    '--disable-gpu',
    '--disable-extensions',
    '--no-first-run',
    '--enable-logging',
    `--log-file=${join(profile, 'chrome.log')}`,
    '--enable-precise-memory-info',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    'about:blank',
  ];
}
function parseLines(state, data) {
  state.buffer += String(data);
  for (;;) {
    const index = state.buffer.indexOf('\n');
    if (index < 0) break;
    const line = state.buffer.slice(0, index).trim();
    state.buffer = state.buffer.slice(index + 1);
    if (!line) continue;
    try {
      state.events.push({ ...JSON.parse(line), driverReceived: stamp() });
    } catch {
      state.errors.push({ ...stamp(), error: 'Non-JSON helper line', line });
    }
  }
}
async function waitForEvent(state, kind, timeoutMs) {
  const until = performance.now() + timeoutMs;
  while (performance.now() < until) {
    const event = state.events.find((item) => item.kind === kind);
    if (event) return event;
    if (state.exited) throw new Error(`Helper exited before ${kind}`);
    await sleep(25);
  }
  throw new Error(`Helper ${kind} timeout`);
}
async function waitForCdp(port, exited) {
  const until = performance.now() + 10000;
  while (performance.now() < until) {
    if (exited()) throw new Error('Chrome exited before CDP was ready');
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`, {
        signal: AbortSignal.timeout(600),
      });
      if (response.ok) return response.json();
    } catch {
      /* endpoint starting */
    }
    await sleep(100);
  }
  throw new Error('CDP connection timeout after 10 seconds');
}
async function connectCdp(url) {
  const socket = new WebSocket(url);
  await Promise.race([
    new Promise((resolveOpen, rejectOpen) => {
      socket.once('open', resolveOpen);
      socket.once('error', rejectOpen);
    }),
    sleep(3000).then(() => {
      throw new Error('CDP WebSocket timeout');
    }),
  ]);
  let nextId = 0;
  const pending = new Map();
  const events = [];
  socket.on('message', (raw) => {
    const message = JSON.parse(String(raw));
    if (message.id !== undefined) {
      const finish = pending.get(message.id);
      if (finish) {
        pending.delete(message.id);
        finish(message);
      }
    } else events.push({ ...stamp(), ...message });
  });
  socket.on('close', () => {
    for (const finish of pending.values()) finish({ error: { message: 'CDP socket closed' } });
    pending.clear();
  });
  return {
    events,
    close: () => socket.close(),
    async command(method, params = {}, sessionId, timeoutMs = 4000) {
      const id = ++nextId;
      const response = await new Promise((resolveReply) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          resolveReply({ error: { message: `${method} timeout` } });
        }, timeoutMs);
        pending.set(id, (reply) => {
          clearTimeout(timer);
          resolveReply(reply);
        });
        socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      });
      if (response.error) throw new Error(`${method}: ${JSON.stringify(response.error)}`);
      return response.result;
    },
  };
}
async function osCensus(pid) {
  if (!pid) return [];
  const { stdout } = await execFileAsync(
    'powershell.exe',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      join(root, 'verification/phase6d3/process-snapshot.ps1'),
      '-RootPid',
      String(pid),
    ],
    { windowsHide: true, timeout: 8000 },
  );
  return JSON.parse(stdout.trim());
}
async function exactPidsAlive(ids) {
  if (!ids.length) return [];
  const { stdout } = await execFileAsync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `@(Get-Process -Id @(${ids.join(',')}) -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id) | ConvertTo-Json -Compress`,
    ],
    { windowsHide: true, timeout: 5000 },
  );
  const parsed = stdout.trim() ? JSON.parse(stdout.trim()) : [];
  return Array.isArray(parsed) ? parsed : parsed == null ? [] : [parsed];
}
async function waitForRootExit(attempt, timeoutMs = 5000) {
  const until = performance.now() + timeoutMs;
  while (performance.now() < until) {
    if (attempt.rootExit || !(await exactPidsAlive([attempt.rootPid])).length) return true;
    await sleep(100);
  }
  return false;
}
async function startServer() {
  const port = await unusedPort();
  const server = spawn(process.execPath, ['verification/calendar/serve-expo-dist.mjs'], {
    cwd: root,
    env: { ...process.env, PLANORA_WEB_DIST: webBuild, PLANORA_WEB_PORT: String(port) },
    stdio: 'ignore',
    windowsHide: true,
  });
  const url = `http://127.0.0.1:${port}/phase6d3-memory`;
  const until = performance.now() + 10000;
  while (performance.now() < until) {
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(500) })).ok) return { server, url };
    } catch {
      /* server starting */
    }
    await sleep(100);
  }
  server.kill();
  throw new Error('Isolated verification server unavailable');
}
async function smoke(cdp, port, attempt) {
  const { server, url } = await startServer();
  try {
    const target = await (
      await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })
    ).json();
    const page = (
      await cdp.command('Target.attachToTarget', { targetId: target.id, flatten: true })
    ).sessionId;
    await cdp.command('Runtime.enable', {}, page);
    await cdp.command('Page.enable', {}, page);
    await cdp.command(
      'Target.setAutoAttach',
      { autoAttach: true, waitForDebuggerOnStart: false, flatten: true },
      page,
    );
    await cdp.command('Page.navigate', { url }, page);
    let ready = false;
    for (let i = 0; i < 80; i++) {
      try {
        const reply = await cdp.command(
          'Runtime.evaluate',
          { expression: 'Boolean(window.__phase6d3Memory)', returnByValue: true },
          page,
        );
        if (reply.result?.value === true) {
          ready = true;
          break;
        }
      } catch {
        /* navigation */
      }
      await sleep(100);
    }
    assert(ready, 'Verification page did not initialize');
    async function evaluate(expression) {
      const reply = await cdp.command(
        'Runtime.evaluate',
        { expression, awaitPromise: true, returnByValue: true },
        page,
      );
      assert(!reply.exceptionDetails, `Evaluation failed: ${expression}`);
      return reply.result?.value;
    }
    await evaluate('window.__phase6d3Memory.seed()');
    const generated = await evaluate('window.__phase6d3Memory.generate()');
    assert(generated?.phase === 'generated', 'Small synthetic backup did not generate');
    const fingerprint = await evaluate('window.__phase6d3Memory.fingerprint()');
    const attachedWorkers = cdp.events.filter(
      (event) =>
        event.method === 'Target.attachedToTarget' &&
        event.sessionId === page &&
        event.params?.targetInfo?.type === 'worker',
    );
    assert(attachedWorkers.length > 0, 'SQLite worker did not attach');
    attempt.smoke = {
      generatedBytes: generated.generatedBytes,
      fingerprint,
      workerTargetIds: attachedWorkers.map((event) => event.params.targetInfo.targetId),
      url,
    };
  } finally {
    server.kill();
  }
}
async function attemptConfiguration(mode) {
  const profile = mkdtempSync(join(tmpdir(), 'planora-phase6d3-job-diagnostic-'));
  const port = await unusedPort();
  const expectedFlags = flags(profile, port);
  const attempt = {
    mode,
    ...stamp(),
    profile,
    port,
    expectedFlags,
    helperEvents: [],
    errors: [],
    cleanup: {},
  };
  report.attempts.push(attempt);
  let child, cdp, helperState;
  const observedPids = new Set();
  try {
    mkdirSync(join(profile, 'downloads'));
    if (mode === 'A') {
      child = spawn(chromePath, expectedFlags, {
        cwd: root,
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true,
      });
      attempt.rootPid = child.pid;
      child.stderr.on('data', (data) => {
        attempt.stderr = ((attempt.stderr ?? '') + String(data)).slice(-4000);
      });
      child.once('exit', (code, signal) => {
        attempt.rootExit = { ...stamp(), code, signal };
      });
    } else {
      helperState = {
        buffer: '',
        events: attempt.helperEvents,
        errors: attempt.errors,
        exited: false,
      };
      child = spawn(
        'dotnet',
        [
          helperPath,
          chromePath,
          profile,
          String(port),
          mode === 'B' ? 'diagnostic-nojob' : 'diagnostic-job',
        ],
        {
          cwd: root,
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
        },
      );
      attempt.helperPid = child.pid;
      child.stdout.on('data', (data) => parseLines(helperState, data));
      child.stderr.on('data', (data) => {
        attempt.stderr = ((attempt.stderr ?? '') + String(data)).slice(-4000);
      });
      child.once('exit', (code, signal) => {
        helperState.exited = true;
        attempt.helperExit = { ...stamp(), code, signal };
      });
      const created = await waitForEvent(helperState, 'created', 5000);
      attempt.rootPid = created.value.pid;
      assert(created.value.mode === (mode === 'B' ? 'nojob' : 'job'), 'Helper mode mismatch');
      assert(
        created.value.suspended && (mode === 'B' || created.value.assignedBeforeResume),
        'Suspended assignment mismatch',
      );
      assert(
        created.value.command.includes(`--user-data-dir=\"${profile}\"`),
        'Profile identity missing from helper command',
      );
      await waitForEvent(helperState, 'resumed', 5000);
    }
    observedPids.add(attempt.rootPid);
    const version = await waitForCdp(port, () =>
      Boolean(
        attempt.rootExit || attempt.helperEvents.some((event) => event.kind === 'process-exited'),
      ),
    );
    cdp = await connectCdp(version.webSocketDebuggerUrl);
    const info = (await cdp.command('SystemInfo.getProcessInfo')).processInfo ?? [];
    assert(
      info.find((entry) => entry.type === 'browser')?.id === attempt.rootPid,
      'CDP endpoint belongs to another browser',
    );
    attempt.cdp = { version: version.Browser, processInfo: info, readyAt: stamp() };
    for (const item of info) observedPids.add(item.id);
    attempt.osCensus = await osCensus(attempt.rootPid);
    for (const item of attempt.osCensus) observedPids.add(item.id);
    await sleep(2000);
    assert(
      !(attempt.rootExit || attempt.helperEvents.some((event) => event.kind === 'process-exited')),
      'Chrome exited during stability window',
    );
    await cdp.command('Browser.getVersion');
    attempt.startup = 'PASS';
    if (mode === 'C') await smoke(cdp, port, attempt);
  } catch (error) {
    attempt.startup = 'FAILED';
    attempt.errors.push({ ...stamp(), error: String(error) });
  } finally {
    if (cdp) {
      try {
        await cdp.command('Browser.close', {}, undefined, 2000);
      } catch {
        /* already closed */
      }
      cdp.close();
    }
    if (mode === 'A') {
      if (!(await waitForRootExit(attempt, 3000))) child.kill();
    } else if (child && !helperState.exited) {
      try {
        child.stdin.write('stop\n');
      } catch {
        /* helper closed */
      }
      const until = performance.now() + 5000;
      while (!helperState.exited && performance.now() < until) await sleep(50);
      if (!helperState.exited) {
        attempt.errors.push({
          ...stamp(),
          error: 'Helper stop timeout; terminating exact helper PID',
        });
        if (mode === 'B' && (await exactPidsAlive([attempt.rootPid])).length)
          attempt.errors.push({
            ...stamp(),
            error:
              'Unassigned Chrome root still alive; stopping comparison before helper termination',
          });
        else child.kill();
      }
    }
    await sleep(1000);
    try {
      attempt.finalCensus = await osCensus(attempt.rootPid);
      for (const item of attempt.finalCensus) observedPids.add(item.id);
    } catch (error) {
      attempt.errors.push({ ...stamp(), error: `Final census: ${error}` });
    }
    for (const event of attempt.helperEvents) {
      if (event.kind === 'snapshot')
        for (const pid of event.value.listed?.map((row) => row.pid) ??
          event.value.descendants ??
          [])
          observedPids.add(pid);
      if (event.kind === 'notification' && event.value.pid > 0) observedPids.add(event.value.pid);
    }
    try {
      attempt.cleanup.observedPidsStillAlive = await exactPidsAlive([...observedPids]);
    } catch (error) {
      attempt.cleanup.observedPidsStillAlive = null;
      attempt.errors.push({ ...stamp(), error: `PID check: ${error}` });
    }
    const log = join(profile, 'chrome.log');
    if (existsSync(log)) {
      const contents = readFileSync(log, 'utf8');
      attempt.chromeLogTail = contents.slice(-12000);
      attempt.gpuExitCodes = [
        ...contents.matchAll(/GPU process exited unexpectedly: exit_code=([^\s]+)/g),
      ].map((match) => match[1]);
      attempt.gpuFatal = contents.includes("GPU process isn't usable");
    }
    const resolved = realpathSync(profile);
    const temp = realpathSync(tmpdir());
    if (
      resolved.startsWith(temp + sep) &&
      attempt.cleanup.observedPidsStillAlive?.length === 0 &&
      (mode === 'A' || helperState.exited)
    ) {
      try {
        rmSync(resolved, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
        attempt.cleanup.profileRemoved = true;
      } catch (error) {
        attempt.cleanup.profileRemoved = false;
        attempt.errors.push({ ...stamp(), error: `Profile removal: ${error}` });
      }
    } else attempt.cleanup.profileRemoved = false;
    attempt.completed = stamp();
  }
  return attempt;
}

let failed = false;
try {
  assert(process.platform === 'win32', 'Windows only');
  assert(existsSync(chromePath) && existsSync(helperPath), 'Chrome or offline helper unavailable');
  assert(existsSync(join(webBuild, 'phase6d3-memory.html')), 'Build isolated route first');
  for (const mode of ['A', 'B', 'C']) {
    const attempt = await attemptConfiguration(mode);
    console.log(
      `${mode}: ${attempt.startup}, CDP ${attempt.cdp ? 'ready' : 'unavailable'}, GPU fatal ${attempt.gpuFatal ?? false}, cleanup ${attempt.cleanup.profileRemoved}`,
    );
    if (!attempt.cleanup.profileRemoved || attempt.cleanup.observedPidsStillAlive?.length) {
      failed = true;
      report.errors.push({
        ...stamp(),
        error: `Cleanup uncertain after ${mode}; comparison stopped`,
      });
      break;
    }
  }
} catch (error) {
  failed = true;
  report.errors.push({ ...stamp(), error: String(error) });
} finally {
  report.status = failed
    ? 'STOPPED_CLEANUP_UNCERTAIN'
    : report.attempts.every((attempt) => attempt.startup === 'PASS')
      ? 'STARTUP_PASS'
      : 'COMPARISON_COMPLETE_STARTUP_BLOCKED';
  report.completed = stamp();
  writeFileSync(output, await prettier.format(JSON.stringify(report), { parser: 'json' }));
  console.log(`Diagnostics: ${output}`);
}
if (failed) process.exitCode = 1;
